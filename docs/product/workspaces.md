# nohmi workspaces and interfaces

> October 18 Finance experience revision: the consolidated [design](../implementation/specs/2026-10-18-finance-experience-design.md)
> and [implementation plan](../implementation/plans/2026-10-18-finance-experience.md) define the target for setup,
> Spending, Chat, Automations, Activity, and manual workflow coverage. They supersede conflicting
> earlier setup targets below. The current [Finance review-bypass policy](../design/pages/finances.md#accepted-direction-approvals-and-finance-activity) supersedes the budget-only human approval exception. This is not a
> declaration that the redesigned experience has shipped.

- Status: Target product contract; current implementation is recorded separately
- Last reconciled: 2026-09-10

## The workspace model

nohmi is a personal harness: the context, tools, and controls built around a person whose life
increasingly happens through digital systems. It unifies fragmented provider data into understandable workspaces, gives the person
simple first-party interfaces for direct control, and gives authorized agents consistent tools for
understanding, triaging, and resolving work on the person's behalf.

Each workspace combines a familiar application, a trustworthy ledger, an expert steward, a
maintenance workflow, and narrow tools. The UI, public API, and MCP operate on the same records and
policy boundaries; none of them keeps a separate interpretation of the person's life.

Provider differences are normalized into small, stable, workspace-native concepts so an agent can
learn the nohmi contract once instead of repeatedly interpreting Gmail, iCloud, Plaid, or another
provider's incidental vocabulary. Normalization reduces entropy for models without discarding the
provider identity, capability, revision, or evidence needed for faithful reconciliation.

Today is the cross-workspace operating surface, not a workspace. It presents the small set of
commitments, decisions, exceptions, and completed work that matter now without flattening the
workspace models into one generic record type.

Today answers “what needs me today, and is everything else fine?” It owns no domain
records. It orders the briefing, shows the morning and evening charts edited in Tasks and
owns the morning notification. The [December revision](../knowledge/workspaces/today-and-rituals.md#rituals)
routes Sunday planning through the coordinator and payday through Finances. Both publish decisions.
Each workspace contributes rows, a checked-at time and a coverage state to one shared glance
payload that feeds Today, widgets, the morning notification, the Mac menu bar and Siri. Without
an agent, Today orders rows by fixed rules; ranking with reasons appears only after an agent is
added. See [master design 6.2](master-design.md#62-today-the-daily-operating-surface).

## Workspace choice and access

One app serves the authorized subset of Mail, Tasks, Calendar, Finances and Notes. Hide and restore
a workspace without changing access. Enforce role and grant restrictions on every surface.
Use [the approved workspace defaults](master-plan.md#workspace-defaults) and
[effective autonomy](workspace-stewardship.md#effective-autonomy) in each domain.

## Shared agent conversation

Agent Chat is the coordinator’s channel across windows. Each workspace keeps one specialist
identity and channel. The coordinator reads authorized summaries, asks specialists for help
and brings choices back to the person. Only the owning workspace executes an authorized change.

On its external schedule the coordinator prepares the morning brief. Today still computes
its fixed order and sends the enabled morning notification if no coordinator is connected.
During the day it updates the brief quietly unless a decision is needed, waiting matters,
or the person's plans for today change.

## What makes a workspace worth switching to?

Start with a job someone currently splits across apps. Bring the whole job into one coherent experience.
Keep the account, source and any provider limits visible where they affect the outcome. A person
should be able to use just one workspace and get its full everyday value without setting up an agent.

| Workspace | What the person can do directly | What upkeep can reduce to one decision |
| --- | --- | --- |
| Mail | Search work and personal accounts together, read the whole thread, reply from the right address and file it without switching apps. | After filing receipts under an approved rule, flag the one that asks for a response. “Reply about the missing invoice?” opens an editable draft. |
| Finances | Follow a charge from a bank or card statement to a subscription, its budget impact and what remains before payday. Correct the category in place. | Match posted charges to known bills and show the exception. “Update the expected bill from $12 to $18?” shows the charges and changes only the forecast. |
| Tasks | Capture work, organize a project, set a reminder and finish it from the day's list. | Identify a promise in Mail, check for an existing task and ask “Add the renewal to Friday’s list?” |
| Calendar | Compare calendars, respond to invitations and move events while preserving private details. | Find a conflict and an available alternative. “Move the focus block to 3 pm?” leaves the meeting untouched. |

For Mail, use Gmail and other dedicated mail clients as the quality bar. For Finances, combine
the everyday jobs a person might spread across Rocket Money, Monarch, SoFi and their bank.
These are experience references. Institutions remain authoritative for balances and transactions.
Banking actions such as transferring money or paying a bill stay with the institution.

## Workspace summary

| Workspace | Primary purpose | Meaning of maintained |
| --- | --- | --- |
| Mail | Unify communication and let the person read, search, compose, send, organize, and resolve messages without returning to each provider. | No important communication is untriaged, required replies and derived commitments are visible, safe routine work is completed, and uncertainty is queued. |
| Tasks | Become the person's authoritative working system for captured commitments after importing them from external providers. | No commitment is unprocessed, incorrectly placed, stale, infeasible, or disconnected from the goals and context that give it meaning. |
| Calendar | Unify the person's time across accounts and make nohmi the primary place to view, create, change, and reason about events. | Conflicts, invitations, duplicate events, missing buffers, overload, and other decisions are resolved or explicitly waiting for the person. |
| Finances | Unify financial accounts into an understandable budget, cash-flow, balance, transaction, and net-worth system. | Posted activity is reconciled and understood, plans reflect current evidence and priorities, risks are visible, and irreducible questions are queued. |
| Notes | Hold what the person writes in pages of any shape, with real records from the other workspaces on them. | The person's words are theirs alone. Titles, links and fields are filled in with Undo, and merging pages is asked first. |

## Shared interfaces

Every workspace should expose the following interfaces over one domain-owned source of truth.

| Interface | Goal | Purpose |
| --- | --- | --- |
| App, web, desktop, and future mobile UI | Make the workspace immediately familiar and calm. | Let the person use nohmi as their normal mail client, task manager, calendar, or financial dashboard while progressively disclosing intelligence, provenance, policy, errors, and recovery. |
| Public API | Provide the authoritative product boundary. | Enforce identity, ownership, policy, revisions, idempotency, audit, connector behavior, and durable workflow state for every caller. |
| Guided setup and workflow definition | Learn how this person wants the workspace to operate. | Interview for goals, source meanings, constraints, preferred reviews, notification boundaries, and the person's ideal workflow; propose configuration and rules for approval instead of requiring them to translate their needs into settings. |
| MCP orientation and status | Let an unfamiliar agent understand the workspace quickly. | Report capabilities, freshness, health, active guidance, outstanding work, applicable knowledge, missing context, and the next safe action. |
| MCP maintenance intent | Let an external scheduler or person invoke a complete domain workflow with a small instruction. | Start or resume the domain-owned maintenance turn without requiring the client to reproduce expertise or orchestration. |
| MCP surgical tools | Give agents precise access to exact records and decisions. | Support free-form questions and narrowly scoped reads, previews, corrections, and authorized actions such as reading a balance or inspecting one event. |
| Questions and reviews | Preserve human judgment without blocking unrelated work. | Persist the work nodes created by setup and maintenance: what nohmi did, what it could not safely decide, the evidence behind each question, and the consequence of each answer. |
| Settings and recovery | Make control and degraded state obvious. | Expose sources, synchronization, permissions, agent access, guidance, rules, connector failures, retries, exports, and deletion. |

Texting is a shared general inbox across these interfaces, not another workspace. It routes each
free-form request, answer, or exact review to its owning workspace; workspace maintenance may
publish concise SMS results and questions through Texting according to the person's global and
per-workspace settings. The complete contracts are
[`texting and SMS`](texting-operations.md) and
[`per-workspace settings`](workspace-settings.md).

## Source data and history

**Target across all four workspaces.** From an item, open **Original** to see the source as
received and **History** to compare versions and follow actions in either direction. Show
source fields alongside nohmi’s labels, interpretations and user corrections. Preserve original
values and attachments separately from normalized fields. Identify reconstructed formats and
unavailable originals explicitly. For local records, start with the first saved version.

From each workspace, **All records** opens the full collection independently of the current
inbox, dashboard, search index or review queue. Offer **Export all** and **Export this selection**
with explicit account, date, status, field and file coverage. Include archived, completed,
unclassified and otherwise hidden records. Let the owner inspect recoverable Trash separately.
Provide one account-wide export as well as workspace exports, including shared surfaces such
as decisions, conversations, knowledge, rules, settings and Activity. Respect ownership and
retention for each record. Keep secrets and other people’s private data out of the archive.

| Workspace | What must survive a full export |
| --- | --- |
| Mail | Individual messages across folders, headers, bodies, original message files and attachments where supplied, drafts, thread links, labels, dispositions and delivery history. |
| Tasks | Lists, projects, tasks, reminders, recurrence and exceptions, checklists, completion and reopening history, source links, goals, habits and observations. |
| Calendar | Source calendars, events, series and exceptions, zones, attendees and responses, cancellations, linked holds and private overlays kept distinct from provider events. |
| Finances | All accounts and transactions, original descriptions, exact amounts, currency, posting and pending history, imported rows, balances, splits, transfer links, categories, rules, budgets and supporting evidence. |

Make inspection and export available from account settings even before workspace setup.
For Finances, this scoped path opens only authorized retained records, history and export.
Apply the same limits to agent tools. It cannot mark setup complete, unlock ordinary workspace
entry or authorize edits. No scheduled review, agent or fresh provider connection is required. A disconnected source leaves retained records accessible with their last sync time.
Show what was never fetched, removed or expired and how to repair incomplete coverage. Never
present a provider limit, unavailable file or interrupted export as an empty or complete dataset.

Offer the same full traversal, original reads and bulk export via API and MCP for authorized
workspace data. Let the owner grant standing access and revoke it. Distinguish reading, exporting,
sharing externally and editing. Recheck scope at every page, file and download. A blocked item
must not leak through counts, history or linked evidence. Existing [owner-only knowledge
controls](user-knowledge.md) still apply. An agent cannot obtain an owner archive through a
workspace grant. See [I7](../issues/master-plan/05-personal-intelligence.md#i7--inspect-and-export-all-data).

## Agent parity verification

Every supported workspace capability must have a documented typed agent path or a named
provider-consent, security, or unsupported-capability boundary. Coverage includes settings,
search, reviews, history, and recovery as well as ordinary domain records. Test each operation
through MCP into the authenticated API and real persistence, with the documented behavior under
both review-bypass settings. Registration tests and mocked API success do not establish working
parity; verify returned data, persisted effects, ownership, and recovery outcomes. Provider runtime
verification remains separate from deterministic tests.

MCP coverage is measured by complete user outcomes and all supported operation variants, not by
the number of tools. Tool names, typed arguments, lifecycle verbs, pagination, revisions, and
recovery instructions must form a coherent interface across workspaces. Each operation has an
executable example and a mapped execution test; a declared or skipped test does not establish
coverage. Existing interface exceptions require explicit documentation and intentional migration.

The [cross-workspace parity design](../implementation/specs/2026-10-11-workspace-agent-parity-design.md)
and [implementation plan](../implementation/plans/2026-10-11-workspace-agent-parity.md) describe the
approved implementation scope. The [capability inventory](../engineering/workspace-agent-capabilities.md)
and [execution evidence](../engineering/workspace-agent-execution.md) distinguish branch-local
implementation and verification from production deployment and provider consent.

## Workspace search

Each workspace has one first-class search entry in its header. It searches the workspace's
records, settings fields, navigation, actions, and open reviews, independently of the current
page filters. Calendar also recognizes dates and days. A result opens its existing record view,
settings field, editor, or review flow; search never silently executes a write. Results identify
archived/completed items and hidden calendar sources, exclude deleted/trash content, and describe
available synced data rather than implying a live provider-wide search. The same interaction,
result groups, and keyboard behavior apply across all four workspaces, with inline results in
the shared mobile search drawer. Details live in the [design system](../design/system.md#workspace-discovery).

## Mail

### Goal

Mail is a complete unified mail client informed by the interaction patterns people already know
from Gmail, Apple Mail, and Superhuman. nohmi should make multiple accounts feel like one coherent
inbox while always preserving account identity, provider capabilities, and source fidelity.

### Direct interface

- Unified and per-account inboxes, folders, labels, saved searches, and smart views.
- Fast reading, search, keyboard navigation, composition, drafts, replies, forwarding, and sending.
- Provider-aware archive, trash, spam, unsubscribe, snooze, move, label, mark-read, and batch flows.
- Visible sync freshness, account identity, unsupported actions, connector errors, and recovery.
- Contextual links to tasks, events, receipts, orders, people, and financial activity.

### Agent interface

- Run guided setup to learn account roles, important relationships, communication boundaries,
  review preferences, and the person's desired triage workflow; propose rules for approval.
- Orient with mailbox inventory, capabilities, freshness, active guidance, and unresolved work.
- Search and read exact conversations without exposing provider credentials.
- Triage communication into needs-reply, informational, invitation, receipt, newsletter, and other
  domain-owned meanings.
- Draft or execute only actions permitted by active policy and preserve exact evidence for every
  consequential mutation.
- Maintain Mail toward zero untriaged important communication, producing questions and a durable
  review rather than hiding uncertainty.

### Plain inbox rules

Mail sorts the inbox before any agent is connected. Plain rules, not a model, file receipts and
newsletters out of the main list: mail from a machine-style sender (no-reply, notifications,
receipts, orders and similar) or from Gmail's Promotions and Updates categories. A no-reply address is
caught however it is written ("friends-noreply", "no_reply"). Two kinds of machine mail stay in the
inbox: account and security notices, and mail that asks for an action. A sign-in code stays for an
hour, then is filed. Only mail from people counts as needing a reply, and unstarred mail older than
thirty days no longer does. One mass email, whose text offers a way to unsubscribe, never counts,
starred or not. A conversation the person wrote last in is listed under "Waiting on" for fourteen
days; it is never put back in the inbox. **Not expecting a reply** takes it off, with Undo, until
someone writes again. One status line at the top of the inbox reads like “3 need a reply, 2 waiting on others, 41
handled today”. **All** shows every conversation from every sender, starred and waiting ones included, **Main** what the rules kept in front and **Updates** what they
filed. **Move to Main** keeps a conversation in Main from then on, with Undo. Nothing changes at the provider. Agents read the same counts with
`get_mail_rule_summary` and change the same setting with `keep_mail_in_inbox`. `clear_mail_need` is "Not expecting a reply" for
agents.

The newest message of a conversation has one brief: a summary an agent wrote, the event it is about
and the likely next step. The person sees it before the email, and agents read the same brief in
`read_mail`. `summarize_mail` writes it for exactly one message; a newer message hides it. Mail never
adds an event by itself: the person checks it and presses Add to calendar.

An open conversation in the inbox has one main button, **Got it** unless the brief suggests another. It archives the email, in the
provider's mailbox too, and opens the next one: the next person who needs a reply, or the next row.
The one toast offers Undo. An email with no text shows its files in place of an empty body.

### New senders

The first mail from someone the person has never corresponded with asks one yes/no question on
Mail's Decisions page: “Let Pat in?”. It is swipeable and has Undo. Screen out keeps that
sender out of Main without deleting any mail; it stays in All; the answer can be reversed under
Settings → Mail → New senders. People the person has written to, addresses whose first message is
older than fourteen days and machine-style senders are never screened. Screening is a plain rule
and works with no agent connected. Agents read the same card with `get_mail_sender_screening`,
list answers with `list_screened_mail_senders` and record the person's answer with
`screen_mail_sender`.

### Handled for you

The inbox status line answers three things: what needs you, what is waiting on others and what was
handled. Each count opens what it counted. The handled count opens the day's recap: receipts and
newsletters the rules filed, and conversations an agent archived, snoozed or drafted, with counts.
Each conversation is one tap away and each item has Undo. What Mail learned is listed under it, each
with Undo. The inbox also groups the last seven days of filed mail by kind; agents read the same
groups in `get_mail_glance` and open one with `list_mail` (`rules: filed`, `filing`). On a day when nothing was handled there is
no recap. The recap is in the app only; nohmi does not text or push it. Agents read the same recap
with `get_mail_recap` and undo an item with `undo_mail_recap_item`.

Widgets and Siri read one combined glance (`GET /v1/mail/glance`, MCP `get_mail_glance`): who needs a
reply and who the person is waiting on, by name and longest first, the next new sender, what was
handled today and when Mail last checked. It has no unread count and uses the same rules as the
status line, so the widget and the inbox never disagree.

The main Mail widget is "Needs you" on the Mac and iPhone: names first, then subject, then how
long. There is never an unread-count widget. On the iPhone Lock Screen it shows names only, unless
the person turns subjects on. "Handled today" appears only in the footer. A "New sender" widget asks
the inbox's new-sender question with No and Yes, offers Undo, and deletes nothing. A "Waiting on"
widget lists people the person is waiting to hear from; tapping one opens that conversation with a
reply started. Siri answers "What needs me?" out loud, and "Draft a reply to…" saves a nohmi draft
on the conversation (reusing an unsent one) and opens it for review; when it cannot check for an
existing draft, or the only one belongs to a Mail decision, it opens the conversation without
saving one and says so. Siri never sends mail. The app registers only Mail's two phrases, "What
needs me?" and "Draft a reply to…". On iPhone a Mail Focus filter narrows which accounts widgets
and Siri show and applies one of the interrupt answers on the device while that Focus is on;
Finance is never held back. Shortcuts gets three plain actions with no phrase of their own: Get
mail that needs me, Check mail now and Snooze thread. Get mail that needs me returns up to six
conversations with the total and whether some weren't listed, and fails rather than answer from
an older copy. Mail is not
indexed for Spotlight or Siri,
and there is no "watch this thread" Live Activity for now.

### What needs you

Mail learns which senders need the person from plain counts, with no model: replies and reply
speed, stars, setup and decision-card answers, conversations opened then archived without a reply,
and mail never opened, over the last 180 days. Finishing Mail setup seeds these counts from history;
after that they are rebuilt at most once a day. A habit for one sender applies on its own and
changes the inbox's “need a reply” count; Mail settings list each one under Learned from your mail
with a control to remove it. A broader rule, such as everyone at one company, applies only after
the person answers a yes/no suggestion. “Not this kind” on a decision card dismisses it and keeps
that kind of decision from that sender out until the person removes the preference. Learning never
sends mail or changes anything at the provider. Agents read the same state with
`get_mail_learning` and record the person's answers with `answer_mail_learning`.

### Manage Mail

After each inbox review, Manage Mail can publish one brief inbox-wide status per hour. Lead with what needs attention and any deadline. On iPhone it lies over the blurred list, under the page's drawing, and stays short. The header's X dismisses it and turns back into the menu, whose first row shows it again. Without an active Mail agent, the inbox menu offers **Add an agent**. Person-facing Mail text says “agent”: no screen, toast, accessibility label or notification says inbox upkeep, host, subscription host or Manage Mail. Those remain internal names in code, APIs and agent instructions. Agent setup has three steps. First the person connects a dedicated Mail agent using their subscription; nohmi notices the registration itself and moves on, with no connection check to press. Second, about ten yes/no cards drawn from the person's own mail of the last two weeks ask whether the first guess is right (“I would have flagged this. Right?”). Third, one question: “How often should I interrupt you?” Setup ends on the first real decision cards, not in chat. Decisions and Inbox summary appear after registration. Mail chat saves messages independently of Orchestrator; an available subscription host can answer immediately and scheduled-only hosts answer on upkeep. Tapping the message opens earlier updates. The external host owns the actual review cadence.

Decisions live in their own tab, which also asks about new senders. Users can create a list from the filter row or hold a list to rename it, edit its details, or change who manages it. Turning off agent management preserves membership and reserves edits for the owner.

One row of chips picks what shows: nohmi's own views (All, Unread, Starred, Main, Updates and the folders), then the person's lists. Every connected inbox is always included. The native tab bar orders Decisions, Inbox and Chat first, with Compose as a separate action. The Decisions tab brings
review cards, saved lists, and agent conversations together.

The iPhone setup uses the signup tour’s avatar, aura, and glass Back control on every step. Each title fits on one line. On the check step, Back undoes the last answer. A calibration answer records the sender, the first guess and whether the person agreed; the agent reads it with the rest of the profile and treats a disagreement as a strong signal. With no recent mail, the step says so and setup continues.

The interrupt question has three answers: Only when it can't wait (default), Once a day, and As it happens. Only when it can't wait sends ordinary decisions to the daily digest and interrupts for a consequential change. Once a day keeps everything in the digest unless a deadline falls before it. As it happens interrupts for any time-sensitive change. It replaces the earlier Quiet, Balanced and Proactive profile and its three review levels; existing accounts keep their alert behavior (Quiet becomes Once a day, Balanced becomes Only when it can't wait, Proactive becomes As it happens). The inbox goal and standing instructions are not asked during setup. They stay in Mail settings, where the goal can be left empty, chosen from Inbox zero, Prioritize replies, or Stay on top of follow-ups, or written in the person’s own words. Existing channel, privacy, quiet-hour and action permissions still apply.

Needs action, Waiting for follow-up, and Unsubscribe from are permanent starter lists. All three
are on by default, setup does not ask about them, and each can be switched off later in Mail settings. A list has a title, description,
linked messages, read state, and last meaningful update. Custom lists expire after 30 days by
default and may be kept permanently. Opening a list acknowledges its current contents; harmless
maintenance retries do not make it unread. Expiration removes the grouping while retaining the
underlying mail. On iPhone, a horizontally scrolling row beneath the inbox selector starts with All and includes each enabled, unexpired review list. Selecting a list filters conversations within the selected accounts and folder. Waiting for follow-up is a local tag. An enabled waiting list hides those threads
from the normal nohmi inbox without archiving at the provider. A reply that requires a decision or
an overdue follow-up brings the thread back. Receipts, deliveries, and promotions can be filed
quietly; exceptional action or a consequential deadline can supersede the routine classification.

Each decision explains why it matters, links to the evidence, and can offer several distinct replies
in the person's voice. Tapping the letter on the card opens all of it, where the person can switch
candidates, edit one, or write and send their own reply. Unknown details can be filled inline with text, date, or time fields or an original
phrase. Sending requires a complete reviewed reply for current evidence and recipients. Chat can
reference a specific decision and request another candidate. On iPhone, the hand tab shows the number of pending Mail decisions and hides the badge when the queue clears. Mail presents one decision at a time, in the [card every workspace uses](../design/decisions.md), and the page scrolls as one. Review lists are with the mailboxes, and their settings in Mail settings. Mail’s Chat tab uses the dedicated Mail subscription host, transcript, and draft. The conversation menu attaches the thread to a Mail chat draft. The person can remove it, send it alone, or include a note. A sent reference opens the source thread. Discussion and pending-decision icons appear in the inbox, while an agent message-read timestamp appears only inside the reader. The reply sheet shows the choices above the draft, including Write my own. Switching choices preserves edits. The card holds Not now and Send. Send waits ten seconds with Undo before anything leaves. Swiping right does the same as Send and swiping left the same as Not now; the other deferrals and dispositions are in the card's menu. Snoozing defaults to tomorrow, supports a chosen number of local calendar days, and
preserves edits. A new consequence that cannot wait breaks that snooze. The secondary permanent
dismissal applies to that decision. Repeated similar dismissals may prompt a suggested preference
that only takes effect after acceptance.

External automation owns scheduling. On invocation it obtains current instructions and policy,
reads relevant evidence, maintains lists and decisions, and resumes outstanding work. Guidance
can shape a draft or a suggestion; learning and list membership cannot authorize provider effects.

## Tasks

**Future scope (decided December 7, refined December 13 and 14, 2026).** Tasks becomes the
actions workspace with to-dos, projects, lists, habits and goals. The day's list
stays first, with a single line of goal context on a task. A reminder becomes a time on a task, and
the morning and evening charts are edited here. The tab keeps the name Tasks. See
[master design 6.6](master-design.md#66-tracking-goals-motives-and-habits) for habits, goals,
remembered context and rituals.

On Expo mobile, the native tab order is To-do, Projects, Lists, Browse (restored December 23, 2026).
Habits and Goals open from Browse, and To-do links to Habits while one is left that day. Projects and Lists
are first-class destinations with separate horizontal pinned rows above their directories.
Pins use the shared workspace preferences; there is no separate Pinned tab. Browse contains
Tasks-only and Reminders-only projections, History, Trash, and Archive as direct destinations.
Upcoming and History are prominent cards above the other view links; Scheduled appears in the Task views group below. Inbox remains the default
list for unorganized tasks under Lists, with no duplicate Inbox link in Views.
The floating add action creates a project or list on its corresponding tab.

### Goal

Tasks is the person's authoritative commitment workspace: a complete task manager with the clarity
of Things or Todoist, planning awareness associated with Sunsama or Akiflow, and fast interaction
patterns associated with Linear. It imports tasks from external providers and becomes the unified
workspace used from then on. Import is a one-time migration that the person may explicitly
re-trigger under a heavy rate limit; repeated imports add genuinely new source commitments,
deduplicate prior material, and do not silently replace nohmi-owned edits. Continuous inbound and
bidirectional multi-provider synchronization remain possible future capabilities, not current
product commitments.

### Direct interface

- Inbox, Today, Upcoming, Open, Later, Projects, long-lived organizational containers, Completed,
  and Trash.
- Quick capture, natural-language entry, keyboard operation, search, filtering, bulk actions, and
  progressive task details.
- Independent deadline, scheduled time, estimate, priority, context, source, project, and lifecycle
  semantics.
- Calendar-aware capacity and timeboxing without making Calendar and Tasks duplicate owners of the
  same meaning: Tasks owns what and why; Calendar owns when.
- A full planning and completion interface that remains useful without an agent.

The product distinction is settled: a Project is a finite outcome, while the higher container is a
durable responsibility or context that can contain many projects and standalone tasks. Keep
**Lists** as the provisional user-facing label because it is already shipped and familiar; do not
introduce **Areas** as the default. A later product review may choose a clearer label without
changing this underlying model.

### Agent interface

- Run guided setup to import existing commitments, learn planning conventions and review cadence,
  and translate the person's preferred workflow into proposed organization and rules.
- Orient with active goals, priorities, capacity, stale commitments, imports, and unresolved Inbox
  material.
- Capture, clarify, organize, estimate, prioritize, split, schedule, defer, complete, and review
  exact commitments through revision-safe operations.
- Explain planning recommendations using the person's goals, constraints, habits, energy, and time
  without manufacturing urgency.
- Maintain Tasks toward zero unprocessed or stale commitments and a feasible, intentional plan.
- Learn how the person organizes and plans while keeping inferred preference separate from action
  authority.

## Calendar

### Goal

Calendar is a unified calendar influenced by Fantastical and Notion Calendar and intended to be the
one place a person needs to view and manage upcoming events. nohmi uses knowledge of the person to
deduplicate, protect privacy, expose realistic availability, and lay out time more intelligently
without obscuring provider truth.

### Direct interface

- Day, week, month, and agenda views across local and connected calendars.
- Complete event creation and editing, invitations, attendee state, recurrence, conferencing,
  location, travel, buffers, privacy, and free/busy behavior where supported.
- Saved calendar sets, search, natural-language creation, drag and keyboard scheduling, and clear
  provider destination controls.
- Deduplication and busy mirroring that show an event once while protecting availability in every
  appropriate calendar.
- Immediate visibility into conflicts, stale synchronization, unsupported mutations, and recovery.

### Next and glances

Calendar answers three questions in order: what's next, what the rest of today holds, and what
later this week affects today (Cooper, December 4 and 6, 2026). It opens on this Next view; Day and
Agenda are one tap away, and the browser adds Week and Month. One API answer (`GET /v1/calendars/today`, MCP
`get_calendar_today`) carries the next commitment with its join link, the rest of today, free
blocks inside work hours, this week's deadlines and the day checks (room for meals, long stretches
with no break, must-dos against free time). It works with no agent.

- Events in progress come first, under Now, each with its own Join.
- One real event shows once. Exact mirrors match by calendar UID, or by title and time across
  accounts. A copy Notion Calendar blocked on another calendar gives way to its original. Luma and
  Partiful invitations match by title and start inside one account. A flight matches by flight number
  within three hours. The event lists every calendar it was found on, and it counts as the person's own
  when any of those is. nohmi hides the copy and never deletes it.
- Next lists events from shown calendars. Only the person's own busy, uncancelled events can
  be next. Dated tasks and reminders show beside events by default, behind one saved toggle.
- Hiding a calendar keeps its events out of the list. Busy time on the person's primary or
  writable calendars still protects the schedule, including hidden time and linked busy mirrors.
  Count overlaps once. Keep hidden titles and calendar IDs out of the answer. Read-only calendars
  belonging to others do not reduce free time. All-day time off blocks availability but does
  not count toward meeting load or meal checks.
- Only offer free blocks when `freeTime.coverage.complete` is true. Missing, disconnected or
  stale sources and unresolved recurring events can leave the day uncertain. Explain the gap
  without treating zero reported minutes as proof that the day is full. Older answers without
  coverage leave availability unknown.
- Widgets, the Mac menu bar and Siri read the redacted answer, so a private event is only "Busy".
  On the iPhone, "Hide titles on the Lock Screen" is a device-only setting, off by default.
- Target, decided December 7, 2026: iPhone "calendar next" and "calendar now" widgets and two Lock
  Screen widgets, a Mac Calendar widget, a menu bar countdown with join, and Siri answers for
  "what's next" and "when am I free". Later: a Live Activity before each event, add event, hold
  time and join by Siri, a large widget, Control Center controls and Apple Watch.
- What is built and what is not is recorded in the implementation log and
  [Calendar widgets and Siri tracking notes](calendar-widgets-siri-tracking.md).

### Agent interface

- Run guided setup to learn calendar meanings, writable destinations, privacy, work hours, buffers,
  travel, protected time, and the person's desired scheduling workflow.
- Orient with time zone, work patterns, protected time, selected calendars, source meanings,
  freshness, and current conflicts.
- Inspect exact events and availability, prepare commitments, manage invitations, and propose
  schedules through provider-aware operations.
- Reason about overload, travel, buffers, meeting density, focus time, and the person's larger
  priorities.
- Maintain Calendar toward zero unexamined conflicts or scheduling decisions while preserving hard
  commitments and approved privacy boundaries.
- Never infer that calendar text or an invitation grants authority for another action.

## Finances

Finances is designed as an automated financial assistant with a strong analytical foundation. Use
available authorized context to make money understandable through visual exploration, explainable
patterns, evidence-backed forecasts, and hypothetical scenarios. Collect additional context for a
clear user benefit, not merely because it might be interesting. Manual operation remains supported;
agent maintenance is the intended way to keep the workspace useful and current. See
[Finance intelligence and visual exploration](finance-workspace-plan.md#finance-intelligence-and-visual-exploration)
for the durable motivation, evidence standards, and human decision boundary.

The [Finance MVP specification](finance-workspace-plan.md) defines the first complete delivery
journey against this larger target. Both Codex and Claude must support separately verified
maintenance and two-way Finance SMS at launch, including durable answers and continuation after
the original agent session ends. Users retain equivalent inspection and manual correction in the
app. Shared Texting owns the conversation; Finance owns meaning, policy and bookkeeping.

An explicit `Finance:` or `Finance context:` SMS records the person's note verbatim as prospective
context. It does not infer an amount, recipient, matching transaction or bookkeeping change. An
unbound ambiguous reply requires clarification. Acknowledgments confirm durable domain receipts;
quiet hours, consent, delivery limits and uncertain provider submission remain visible pending
states. Acknowledging an answer does not claim that its maintenance run has finished.

SMS may approve or reject one exact, current, reversible transaction categorization after its
complete safe proposal and numbered choices have been delivered. It cannot create a permanent
merchant rule, change budget authority, credentials, recipients or connection scopes, or approve
an entire maintenance batch. Those decisions require the authenticated app. Stale proposals never
apply through an old SMS binding.


### Goal

Finances is a unified budget, cash-flow, account-balance, transaction, and net-worth application
informed by strong consumer experiences such as Monarch, Rocket Money, and SoFi. Its intelligence
should combine useful methods from bookkeeping, accounting, controllership, financial planning,
investment analysis, auditing, and coaching without claiming professional credentials.

### Direct interface

- Overview, transaction ledger, review inbox, budget and plan, cash flow, wealth, accounts, goals,
  and settings.
- Unified balances and activity across connected institutions with correction, history and export for existing manual and imported records.
- Explainable categorization, splits, transfers, recurring streams, subscriptions, reimbursements,
  ownership, exclusions, and rules.
- Budget creation and refinement grounded in actual income, obligations, goals, reserves, debt,
  risk, and user-selected priorities.
- Explainable pacing signals for spending materially above or below the approved plan. Both can be
  meaningful: overspending can threaten obligations, while persistent underspending can indicate
  that a stated goal, need, or quality-of-life priority is not actually being served.
- Visible data freshness, missing evidence, connector failures, material risks, and review state.
- Transaction context questions identify exact work and retain immutable answers. Saving context
  completes the question while leaving the financial decision open. Context questions may coexist
  with other financial cases; source links keep those separate decisions understandable.

### Agent interface

- Orient with the expert playbook, profile readiness, accounts, balances, budget, goals, freshness,
  questions, and authority.
- Run an interview-driven setup that learns the person's circumstances, proposes a complete budget,
  obtains the required approval, resolves recent unexplained activity, and configures the person's
  preferred review and maintenance workflow.
- Answer free-form financial questions through narrow account, balance, transaction, connection,
  plan, and health tools.
- Maintain Finances by reconciling and classifying outstanding activity, updating the financial
  picture, and creating a review inbox for decisions that cannot be made safely.
- Explain relevant expert information and tradeoffs so the person can choose their priorities;
  never move money, trade, pay bills, file returns, invent facts, or let confidence replace
  authority.

## Notes

Notes holds what the person writes. **A page owns its words and points at everything else**: a task,
event, project, goal, email or account on a page is that record as it is now, never a copy. Memory is
what nohmi believes about the person; Notes is what they wrote. The [spec](../specs/notes-workspace.md)
has the storage, editor, code and privacy decisions.

### Goal

- Open Notes, press + and write. No title, folder or template comes first.
- Find every page about a record from the record itself.
- Give pages of one kind the same fields when that helps, and never require it.

### Direct interface

- One block editor on iPhone, web and Mac, with Markdown marks, `/` and a Markdown view.
- Pages inside pages, and collections as a list, table or board.
- Markdown and HTML in and out. HTML, CSS, JavaScript and TypeScript run only when the person presses
  Run, apart from nohmi's own page.
- Page history, Trash, and pages hidden from agents.

### Agent interface

- Search, read, create and edit pages in Markdown by block id, and list the pages about a record.
- A hidden page, and everything under it, does not exist for an agent. Only the person can change that.
- An agent moves pages to Trash and never deletes them forever.
- Upkeep is a target, not shipped: it may title, link and fill fields with Undo, and never changes the
  person's words.

## Cross-workspace behavior

- Typed links connect native records without copying them into a generic object.
- User Knowledge supplies goals, relationships, preferences, constraints, habits, and life context
  across workspaces according to purpose and disclosure policy.
- A workspace may ask another workspace for bounded evidence, such as Finance matching an Amazon
  charge to a receipt in Mail, without receiving unrelated private content.
- Cross-workspace actions preserve the initiating purpose, source references, permissions, and an
  auditable explanation of what was disclosed and why.
- Cross-workspace operations preserve every verified success and report completed, failed, blocked,
  and uncertain child results exactly. A sibling failure never turns partial completion into a
  success claim or triggers compensating rollback solely to create an all-or-nothing appearance.
- Today composes outcomes and decisions from the workspaces; it does not own their records or expert
  logic.

## External scheduling

nohmi owns durable execution but does not require one scheduler. A person may invoke maintenance
through ChatGPT or Codex scheduled tasks, Claude recurring tasks or routines, Gemini scheduled
actions or headless automation, an operating-system scheduler, or another MCP-capable host. They may
configure several hosts or schedules for the same workspace or maintenance intent; nohmi does not
select a single owner or prevent this power-user workflow.

The external platform owns cadence and invocation. nohmi owns the meaning of maintenance,
knowledge retrieval, policy checks, durable run state, idempotency, questions, reviews, recovery,
and the verified terminal result; a client should be able to invoke one maintenance intent rather
than reconstruct the workflow. Every declared schedule receives an immutable nohmi-owned local
identity, and scheduled calls must pass it through the authenticated connection; nohmi validates and
propagates it through run, health, revocation, idempotency, and coalescing records. Only a non-secret
credential reference, optional host automation identity, trigger evidence, scope, and idempotency
identity are retained. Manual and otherwise unscheduled invocations leave schedule identity absent.
Compatible concurrent calls coalesce or resume durable work, while conflicting scopes remain
separate and report their own honest result.

## Target versus current implementation

This document defines the complete target. The implementation log, current API and MCP contracts,
database migrations, tests, and production evidence determine what is shipped; documentation and
interfaces must never present target behavior as available before those sources agree.

Calendar opening preferences are account-owned: remember the selected Day/Week/Month view,
open today in that view, and automatically follow the current time by default. People may disable
automatic Follow to start at midnight instead. Explicit links to events, dates, views, or a Follow
state retain their intent. Snap-to-follow can be disabled independently, with Precise, Balanced,
and Generous sensitivity when enabled. These preferences belong in Calendar settings and search.

### Finance configuration and prerequisites

Finance's resumable setup gate merged in
[PR #270 — Complete the Finance workspace and guarded agent workflows](https://github.com/coopersully/personal-os/pull/270).
Ordinary workspace entry requires recorded completion or the persisted migration-time existing-access
grant. Loading and failed reads grant neither. Existing access preserves read/correction workflows
without manufacturing completion or messaging authority. The
[onboarding contract](../design/pages/finance-onboarding-review.md) owns the exact readiness rules.

People review financial context and display preferences, connect a usable or syncing source, and
choose automation now or later. Unknown answers remain valid where supported; a budget is never a
setup prerequisite. Manual-later completion keeps Chat visible with sending locked until its own
registration, verification, and capability requirements pass. Completed setup does not restart when
sources or messaging later fail.

Profile, accounts/records, and budget retain independent canonical editors. Setup and Finance
Settings share fields and mutation contracts; versioned financial facts, effective-dated payroll,
and workspace preferences keep their authoritative stores. Explicit preparation, exact human budget
approval, and record-check actions remain separate. This replaces the earlier ungated-access target,
not the independence of the underlying records. Source implementation does not establish production
or external-host acceptance; see the [implementation log](implementation-log.md).

Finance navigation and disclosure: Financial profile owns durable planning inputs; Accounts owns
connection health and account corrections; Transactions owns pending activity and transaction
checks. Keep Export available. Existing Import controls describe the older client. The
[December target](../knowledge/workspaces/finances.md#decided) connects a synced source for new data. The
standalone Ledger health page is retired without dropping its checks. Budget displays each amount
and assumption once, with visible blocking gaps and expandable supporting detail. Sidebar counts
and attention indicators describe live connected accounts, missing planning inputs, and budget
proposals awaiting approval; optional profile blanks and ordinary pending activity are not errors.

Accounts navigation counts tracked accounts, including retained legacy accounts, and reflects unresolved ownership, missing balances, duplicate concerns, and connection freshness. Wealth shows current KPI cards without duplicating account records. Historical wealth views remain deferred pending reliable recorded balance history. Transaction pending/review shortcuts are omitted; only nonzero diagnostics not guaranteed to enter Reviews remain available on Transactions.

Put Connect in Accounts, corrections in Transactions and budget and goal controls with their records. Account attention is expressed on its record instead of a separate warning card. Posting state and decision-review state remain independent concepts and URL controls.

Finance backlog assessment, canonical profile precedence, grouped evidence and bounded execution
follow [Finance review backlog](finance-review-backlog.md). Historical outstanding work and
selected-period spending are separate scopes; an agent must never report a bounded page as a
complete backlog or clear review records solely to reduce a count.

On mobile Browse, group task projections (All, Tasks, Reminders, Scheduled), Storage (Archive,
Trash), and Preferences separately. Browse has no primary Add action. History contains completed
and cancelled records outside archived containers; Archive contains archived lists/projects
(including projects inside archived lists), and Trash contains deleted records.
