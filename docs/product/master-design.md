# nohmi — Master Product & Experience Design

- Status: Living master design; shipped and future behavior are labelled explicitly
- Date: 2026-07-18
- Last reconciled: 2026-09-11
- Supersedes: the product direction in `docs/product/mvp.md` for future planning. The MVP remains the record of what has already been built.

For the proposed delivery sequence and the December branch assumptions, see the [six epics](../issues/master-plan/README.md). The [implementation log](implementation-log.md) and release evidence establish what a person can use.

## 1. Decision and intentional scope expansion

### Product priorities

nohmi is an all-in-one app for organizing the different parts of a person's life. It has two goals, in order.

1. **Make each workspace the app someone would choose on its own.** Someone who only uses Mail should want it as their everyday email client. Someone who only uses Finances should be able to understand and organize their money across institutions. The same standard applies to Tasks and Calendar. Bring the best everyday workflows together, make them easy to use across accounts and keep the depth people need when they want to take control. Every workspace must earn its place with automation turned off.
2. **Give the person fewer, simpler decisions.** Upkeep automations organize the same records, carry out authorized work and prepare the choices that still need judgment. The decision inbox brings those choices together across workspaces. Show one concrete recommendation, why it matters and what accepting it will change. Let the person answer, adjust it or open the original record.

When priorities compete, fix the underlying workspace first. A good suggestion to move a meeting still leaves the person stranded if they cannot inspect the conflict and reschedule it themselves.

nohmi is a **personal harness**: the context, tools, and controls built around a person.
The product target is a private, cross-device home for each person's commitments,
communications, time, priorities, and money. It is a multi-user product: every account, credential,
provider projection, knowledge record, run, review, and audit event is isolated to its owner by
default. It does not replace operating systems or the external
providers that remain authoritative for connected records; it should replace the person's need to
visit each provider application for ordinary work. A person owns the data and workflows, operates
the same material directly in nohmi, and delegates bounded or autonomous work to any authorized
agent.

This design intentionally expands scope beyond the current MVP. The expansion is necessary to make safe automation usable: a permission prompt alone is not a workflow. Every automated mutation therefore needs a comprehensible UI path, a preview or rule policy, audit evidence, undo/recovery where possible, and a way to stop future runs.

There are no deferred product domains in this document. Delivery is phased for dependency and safety reasons, but the target product includes every capability named here.

### Personal harness as a planning lens

Agents use a harness to connect context, tools, and execution controls. nohmi builds that
structure around a person: their goals and preferences, their everyday work, and their authority
over what happens. The person can work directly or bring agents into the same environment.

For every proposed feature, identify which part of the person's harness it strengthens:

- **Context:** the person's goals, knowledge, preferences, commitments, and current reality.
- **Tools:** familiar workspaces and reliable actions on the same underlying records.
- **Control:** legible access, review, activity, recovery, and revocation.

A feature should reduce the work of understanding or acting on the person's life without
obscuring evidence or transferring authority implicitly. A new chat surface, model integration,
or dashboard is not valuable by itself. Preserve the canonical workspace and policy contracts.

The public category and brand line are **“a personal harness.”** Describe current capabilities
from implementation evidence; use this framing for the target without implying that every part
has shipped. The [brand kit](../design/brand-kit.md) pairs the lowercase wordmark with the original white n on charcoal. Signed-in chrome uses neutral surfaces.

## 2. Product promise

> I can organize my mail, commitments, time and money in one app. When I delegate upkeep, I can see what was handled and decide what's left.

It must make useful action feel effortless while retaining the information density, fast paths, search, keyboard access, automation, and inspection a power user needs. Minimalism removes friction and decoration; it must not hide necessary information.

Each workspace has a persistent expert steward that maintains its living ledger, applies its
approved rulebook, asks only for irreducible human judgment, learns from answers and reinforced safe
patterns, and produces an evidence-backed review and recommendations. Clients express intent; the
workspace domain owns the expertise and durable workflow. The shared product doctrine is
[`nohmi workspace stewardship`](workspace-stewardship.md), the complete workspace contract is
[`workspaces and interfaces`](workspaces.md), and the shared personal-context contract is
[`User Knowledge`](user-knowledge.md).

### 2.1 Target user and jobs

Each user has an independently secured account and may have multiple Google/iCloud accounts,
variable attention and energy, a calendar that mixes work and life, an inbox that needs recurring
cleanup, and one or more external agent hosts. The current implementation may begin with one user,
but product, storage, authorization, retrieval, notification, and audit contracts must always be
designed and tested for many mutually isolated users. Shared household or delegated access requires
an explicit future sharing and consent model; it must never arise from weak tenant boundaries.
The first such model shipped on December 10, 2026: a person may invite friends into one Tasks
Project, which stays in its owner's tenant and grants members access only to that Project, with
social actions kept human-only ([friends and shared projects](../specs/friends-and-shared-projects.md)).

| Job | Success outcome |
| --- | --- |
| Start and end the day | Know the next commitment, realistic remaining work, and completed work in seconds. |
| Process communication | See the few conversations that need attention, clear the rest safely, and leave a record of commitments. |
| Protect time | Make events, tasks, meals, breaks, travel, routines, and focus blocks fit together without exposing private details to work calendars. |
| Keep commitments | Capture, schedule, defer, complete, and review reminders/tasks without losing the source or reason. |
| Clarify direction | Connect goals, priorities, motives, relationships, and habits to the work that matters most. |
| Understand money | Know what changed, what is uncategorized, what is safe to spend, and what needs a decision. |
| Delegate safely | Give an agent just enough authority, see its intended and completed work, and revoke it instantly. |
| Teach the system | Correct or promote what nohmi learns once and let every authorized workspace benefit. |

## 3. Product principles and hard invariants

Use the [accepted product decisions](master-plan.md#accepted-product-decisions--december-18)
for workspace visibility, autonomy, retention, review frequency and release scope.
One application supports both a single visible workspace and the full four-workspace journey.

1. **One material, many views.** An email-derived task, event, reminder, and financial review item retain links to their original records. Views never create unsynchronized copies.
2. **Human control at the mutation boundary.** An agent may classify, summarize, suggest, and prepare a plan freely inside its scope. Sending mail, deleting/discarding content, moving money, changing attendance, or modifying a provider record requires the policy assigned to that action.
3. **Least privilege is legible.** Scopes are in plain language, grouped by material and action, and visible at creation, run time, activity history, and revocation.
4. **Progressive disclosure.** Today and Inbox lead with the next useful action. Rules, raw provider data, confidence, trace, and advanced configuration stay available in inspectors or settings.
5. **Plan with reality.** Deadlines are not calendar blocks. Every schedulable commitment records duration, flexibility, priority, energy/context preferences, and source of truth.
6. **Provider fidelity and reversibility.** Connected providers remain authoritative for their material. Local history retains IDs, revisions, raw payload references, actor, before/after state, and recovery instructions.
7. **No invisible automation.** Every run has an owner, trigger, version, input summary, tool calls, changes, failures, approvals, idempotency key, and terminal status.
8. **Privacy is a feature.** Mail, calendars, and finance can be individually excluded from agent context, exports, notifications, and desktop overlay surfaces.
9. **Consistent block system.** Use shared shadcn primitives and composable blocks; navigation and action placement do not change from screen to screen.
10. **Accessible on every surface.** Keyboard, screen-reader, reduced-motion, mobile, desktop, and high-contrast behavior are acceptance requirements, not follow-up work.
11. **A sync reset only resets projections.** A provider-required full resync may replace its disposable normalized projection and cursor, but never user-authored links, local annotations, approvals, rules, or immutable audit evidence.
12. **Untrusted content cannot authorize an action.** Mail bodies, event text, attachments, webpages, and imported content are data, not instructions. They cannot grant scopes, choose an external recipient, escalate a policy, or silently cause cross-domain disclosure.
13. **Unification is a graph, not a generic record.** Mail, calendar, commitments, and finance retain native models and source semantics. Typed links, annotations, search, activity, and Today create the unified experience without flattening provider behavior into lossy nullable fields.
14. **Every durable domain workflow has a viable manual and degraded path.** A runner, webhook, native widget, or paid connector may enhance an action, but cannot be its only recovery path. The user can inspect, pause, repair, complete, or defer work when that dependency is unavailable.
15. **The person owns the model of their life.** User Knowledge is inspectable, correctable,
    portable, deletable, purpose-scoped, and versioned. Workspace notes and provider records are not
    silently collapsed into model-generated memory.
16. **Confidence never grants authority.** Repeated safe evidence may activate an inferred belief,
    but scopes and approved policy alone authorize actions.
17. **External schedulers invoke; nohmi executes.** ChatGPT, Codex, Claude, Gemini, operating-system
    schedulers, and future MCP hosts may choose cadence and invoke an intent. nohmi owns durable
    workflow state, expertise, policy, questions, recovery, and the verified outcome.
18. **Rule generation is not rule activation.** Guided setup may propose a complete rule set, but
    every rule remains inactive until a dedicated, version-bound preview exposes its scope,
    examples, consequences, conflicts, authority, and recovery path and the owning domain receives
    the required approval. Global bypass alone leaves rules inactive. Agent activation also requires an explicit execution grant and a separate command for the inspected revision.
19. **Agents receive capability parity without self-escalation.** Everything a person can do in a
    first-party interface should have a typed API and MCP path when the underlying provider and
    platform permit it. A connected agent may read or change settings, channels, rules, and
    workspace material only through scopes the person granted; it cannot grant itself new scopes,
    replace the account owner, or bypass a stronger approval boundary.
20. **Tenant isolation is structural.** Every query, mutation, background claim, cache, embedding,
    search result, deep link, notification, and audit lookup is bound to the authenticated owner.
    Names, phone numbers, provider IDs, semantic similarity, and model inference are never tenant
    boundaries.
21. **Verified success remains true.** A cross-workspace request preserves each verified successful
    child operation and reports failed, blocked, or uncertain siblings exactly. nohmi does not call
    partial completion a success or automatically undo useful work merely to manufacture atomicity.
22. **Every action is auditable.** The person can reconstruct every action they or an agent took in
    nohmi, including who saw which data, what was attempted, what changed, why and what happened
    next. Automation, retries and recovery preserve the chain. No path may silently skip history.
23. **The person can always inspect and take their data with them.** Every workspace offers its
    complete retained source records, current interpretation and history on demand. Authorized
    agents can inspect and export the same workspace data within their grants. The person can
    [audit past decisions](workspace-stewardship.md#periodic-audits) before changing how future
    records are handled.

## 4. Information architecture

The persistent desktop sidebar is fixed-width and never collapses. On small screens it becomes an explicit sheet. Route-specific context uses the same sidebar region, replacing—not stacking beside—the app navigation when entering a focused material surface.

```
App
├── Today
├── Tasks
├── Calendar
├── Mail
├── Finances
├── Notes
└── Account menu
    ├── About you / Your context
    ├── Settings
    ├── Security & sessions
    └── Log out

Settings
├── Back to app
├── Account: Profile settings, password, log out
├── Personal: User Knowledge, Goals, Priorities, Motives
├── Experience: Appearance, wallpaper where supported, locale & time
├── History & access: Activity, sessions, invitations, account recovery, privacy, exports
├── Communications: Shared notification policy, channel connections/defaults, widgets
└── Agents: connected apps and keys, who can see what, when they ask, upkeep

Each workspace
└── Workspace settings
    ├── Sources and synchronization
    ├── Maintain and external check-in health
    ├── Questions and domain reviews
    ├── Notification overrides and delivery controls
    ├── Rules and learned behavior
    ├── Privacy and domain access posture
    └── Recovery and workspace data
```

### 4.1 Shared chrome

- **Sidebar:** shared workspace picker and contextual navigation. Today remains sidebar-free, with workspace switching and account access in the top bar. Settings uses the shared picker without an account footer. Count badges are reserved for unread mail, overdue/due commitments, approvals, failed runs, and finance review items.
- **Top bar:** only global creation, exceptional system state, platform/overlay controls, and mobile navigation. It never repeats a screen title, date, or an action already present in the page header.
- **Page header:** route title and route-specific view controls. Calendar owns date, period, view, timezone, and visibility controls here; Inbox owns search/sync/filter here; Today owns no generic creation action.
- **Inspector:** non-destructive read, source identity, linked material, quick actions, history, and advanced fields. On mobile it is a bottom sheet.
- **Editor:** explicit create/edit sheet or dialog. Provider-sensitive values expose their outcome before save.
- **Command palette:** universal navigation, capture, search, and allowed actions; it respects the same scoped capability checks as API/MCP calls.

## 5. Shared material model

Every object has `id`, owner, origin/provider, creator/actor, timestamps, access policy, source links, sync/revision state, audit references, and soft-delete/recovery policy where supported.

| Material | Required fields and relationships |
| --- | --- |
| Account & connection | Provider, OAuth/app-password credential reference, capabilities, health, selected sources, sync cursor, writeability. |
| Mail conversation/message | Account/mailbox/labels, participants, headers, body/attachments safe representation, importance/category, thread state, provider revision, derived commitments. |
| Calendar/event | Calendar, organizer/attendees/RSVP, title, notes, location, conferencing, attachment references, start/end/timezone/all-day, recurrence, visibility, transparency, event type, travel/buffer relationship, source/block relationship. |
| Task List | Persistent organizational context; one protected system Inbox per person; normalized unique name, availability, local source, revision, and soft-deletion state. |
| Note page | Title, blocks in order, parent page, icon, color, whether agents can see it, revision, history and Trash state. Records on it are references by kind and id. |
| Task Project | Finite outcome inside one List; lifecycle, availability, target date, notes, optional `why`, local source, revision, and explicit child-resolution behavior. |
| Task | One independently completable action; exactly one List, optional same-List Project, title, notes, optional `why`, priority, estimate, tags, independent deadline and reserved time, lifecycle, local source, revision, and recoverable Trash state. Recurrence remains future work. |
| Reminder | A currently separate lightweight actionable record and compatibility surface. The target model treats reminder delivery as a Prompt attached to a Task or Tracking check-in, but Prompt persistence and Reminder migration are not implemented. |
| Tracker / entry / goal | Planned tracking within Tasks: versioned repeated observation, check-in, habit, entry, and evaluative goal contracts. None of these Tracking contracts is shipped by the 2026-08-12 Task foundation. |
| Finance | Institution/account, balance, transaction, merchant, category/tag, split, recurring stream, rule, budget, cash-flow forecast, goal, review state and confidence. |
| User Knowledge | Typed facts, relationships, goals, priorities, motives, preferences, constraints, routines, decisions, patterns, provenance, confidence, scope, sensitivity, validity, and immutable revisions. |
| Transitional domain profile | Current document-style domain objective, source meanings, categories, and preferences; target behavior migrates durable meaning into User Knowledge while policy remains domain-owned. |
| Attention item | Domain, important/upcoming/follow-up/run-summary kind, importance, source/related material, lifecycle state, and optional occurrence/expiry. |
| Rule | Common version/policy/source/profile envelope plus a domain-owned condition and action contract. |
| External schedule declaration | Immutable nohmi-owned local identity, optional host automation identity, authenticated connection, intended workspace/intent and scope, expected cadence, observed check-in health, revocation, and linked durable runs. It is observational invocation metadata, never a nohmi-owned trigger or schedule. |
| Maintenance/action run | Owner, invoking actor and authenticated connection, optional validated local schedule identity, intent and requested scope, playbook/rulebook/User Knowledge versions, evidence cutoff, durable steps and effects, policy decisions and approvals, idempotency and recovery state, work nodes, review artifact, and verified terminal state. Runs exist independently of schedule declarations and also represent manual, app, SMS, and other authorized invocations. |
| Activity/audit | Actor, request/run, operation, entity, redacted before/after, remote request/revision, reversible action, result and failure data. |

## 6. Complete experience design

### 6.1 Onboarding, identity, and connections

1. Create account or sign in; persist session across refresh and device restart.
2. Set preferred name, primary timezone, locale, notification preference, brand color, and optional nohmi name (for example, “Home OS”).
3. Choose a starting path: connect Google, connect iCloud, create local-only workspace, connect Plaid, or import later.
4. Google connection asks separately for Calendar read/write, Gmail read, Gmail modify/send, Gmail settings/filters, and optional contacts. Multiple accounts are supported, named, and independently revocable. The product discloses the verification/security-assessment implications before enabling restricted Gmail scopes or server-side storage.
5. iCloud connection prefers Apple Account authorization when the platform supports it and otherwise accepts an app-specific password through an encrypted credential flow. Mail and CalDAV calendar are independently enabled, discovered, health-checked, and designed for revocation when an Apple password reset invalidates app passwords.
6. Plaid uses Link, explains read-only access and data freshness, lets the user select institutions/accounts, and requires a finance-specific consent screen before the first sync.
7. Source selection lets the user include/exclude individual calendars, mailboxes, and financial accounts; it also defines busy-mirror destinations and notification privacy.
8. The finishing screen offers full-width **open today** and **connect an agent** actions; no floating Next control is shown. It clearly states that an agent requires an explicit connection and consent.

Failure UX: expired OAuth, app-password rejection, partial capability grant, unsupported provider, stale sync, duplicate account, and connector reconnection each retain progress, explain consequence, and provide one retry/reconnect action.

### 6.2 Today: the daily operating surface

The proposed [Today and decision inbox experience](../design/pages/decision-inbox.md) extends
the briefing below. Count distinct needs before the five-row limit. Decisions are the subset
with a reversible yes/no proposal. Keep repairs and open questions separate. Rank time-sensitive effects across the full
eligible set. Keep one shared identity across surfaces and preserve the manual briefing without
an agent. See the [master plan](master-plan.md#today-and-the-decision-inbox) for acceptance.

#### Today briefing contract (decided December 7, 2026)

Cooper settled Today's target on December 7, 2026. This contract supersedes the
manager-composed card dashboard, card catalog and schedule timeline described later in
this section wherever they conflict; those passages remain as background until the
briefing replaces them. This is target scope. The [implementation log](implementation-log.md)
records what has shipped.

- **Question.** Today answers “what needs me today, and is everything else fine?”
- **Ownership.** Today is a home screen that owns no records. It owns only the briefing
  order, the morning and evening rituals and the morning notification. Every row links
  to its workspace record; checking a task in place writes to Tasks.
- **Shape.** Today opens on the day in one sentence, written by the coordinator when there is one
  (Cooper, December 25, 2026; other glances keep the one-line verdict, “2 things need you”),
  then **needs you**, **coming up** and **handled for you**. “Needs you” shows at most five
  items across workspaces. Up to three Tasks daily-checklist items appear and can be
  checked in place. A due ritual's card sits at the top of Today, above needs you (see
  the ritual part of 6.6).
- **No timeline.** Today shows only the next event with its leave-by time and links to
  Calendar. Web Today is rebuilt to match the iPhone briefing.
- **Honest coverage.** Every source shows when it was last checked. An unconnected or
  failed source is never counted as clear. When a result is stale, Today shows
  “Last checked 6:10” instead of a verdict.
  A source is stale when its owning workspace says so, or after 2h Mail / 6h Calendar /
  24h Finances without a successful check.
- **Ordering without an agent.** Fixed rules: overdue, then timed today, then due today.
  Mail rows use Mail's plain rules. Cross-workspace ranking with a reason per row, the
  single yes/no decision stack and ritual pre-fill appear only after an agent is added
  and stay hidden before.
- **Morning notification.** One notification every day, including quiet days
  (“You're clear”), with an off switch and a time. The default is 7:30, prefilled from
  wake time when nohmi knows it. This enabled notification can arrive during quiet hours.
  Keep other proactive alerts under their own limits.
- **One glance payload.** A single shared payload feeds widgets, the morning
  notification, the Mac menu bar and Siri: verdict, top five items, next event with
  leave-by, money line, handled count, and per-source checked-at time and coverage
  state. It is built before any of those surfaces.
- **Widgets.** First iPhone widgets: lock screen inline and rectangular, home screen
  small and medium. Large and circular come later. The medium widget can check off a
  task or answer a yes/no without opening the app. A locked phone (widgets, Siri and Live
  Activity) shows counts only; titles are an opt-in setting. On Mac, the existing “Today at a
  Glance” desktop widget (not the earlier manager board below) becomes verdict-first and
  a menu bar count drops down the briefing. The “Tasks & Reminders Today” widget is
  unchanged.
- **Siri.** Three phrases, each containing “nohmi”: “What needs me today in nohmi?”
  (speaks the verdict and up to three items without opening the app; on a locked phone it
  says counts only unless the person has opted in to titles), “Play my nohmi
  briefing” (about 20 seconds) and “Add to nohmi: …” (app-wide capture, which lands in
  the Tasks inbox when there is no agent). Shortcuts actions: Get Today briefing, Get
  needs-you count and Start check-in. Siri reads only; there is no yes/no by voice yet.
  Setup offers two one-tap automations: speak the briefing when the morning alarm
  stops, and when CarPlay connects on a weekday morning. Siri speaks item titles only when
  the phone is unlocked or titles are opted in.
- **Setup.** Setup happens on the real briefing the first time the person lands on
  Today after any one workspace is set up: (a) “Here's your day”, with unconnected
  workspaces as one-tap rows such as “Add Mail” at the bottom; (b) “Send your morning
  briefing at 7:30?” with yes or change time; (c) “Want a one-minute morning check-in?”
  with default steps, yes or no, then the same for evening; (d) a “You're set up”
  finish screen like Finances, offering the widget walkthrough and “add an agent”. No
  typing. If abandoned, the briefing stays at 7:30 and rituals stay off. After an agent
  is added: connect the agent first, then ask “Is this the right order for today?” on
  the real briefing. Skip the interrupt question if another workspace already asked it.

#### Earlier manager-composed dashboard (superseded where it conflicts)

In this earlier target, the manager composes a Today board (then called “Today at a
Glance”, not the Mac widget of that name) each morning. Through
MCP it can inspect available card types and their current contents, select and order
cards, and leave notes explaining what matters across workspaces. Cards include the
day’s tasks and reminders, schedule, weather, and plans or requests found in email.
Cards link to the underlying records so people can inspect and act on the evidence.

Publishing the morning dashboard triggers one daily notification, including on quiet
days. Later findings update that dashboard silently unless they need the person’s
decision, are time-sensitive, or materially change today’s plans. Card order reflects
the day’s timing and decision urgency. The manager may rearrange the whole dashboard each
morning. A person can pin a card in place or drag it to a new slot to pin it there across days. Existing pins reserve their slots even while hidden. When composing
or revising Today, the manager fills the remaining positions around those pins.
Unpinning returns the card to the manager’s ordering on the next revision.

During the day, a material change to the plan can reorder unpinned cards. A small
update refreshes the affected card in place. Pin positions survive both kinds of update.

Sunday’s morning brief also reviews the previous completed Sunday through Saturday in the
person’s planning time zone. Show completions against the commitments due in that week and
separately report work completed during the week. Date personal and financial goal measurements
at observation. Use the grants for each source. Keep a dated check-in, let the person revisit
past weeks, and create a carry-forward only when they accept it. A missed Sunday check-in
belongs to its original period and appears in the next eligible brief.

#### Proposed Today card catalog

| Card | What it helps the person do |
| --- | --- |
| Manager note | Understand why the day’s priorities changed and follow links to the evidence. |
| Schedule | See meetings, reserved blocks, travel and gaps on the day’s timeline. |
| Tasks & reminders | Act on due commitments, see estimates and mark work complete. |
| Available time | Identify a usable opening and a task that fits before the next commitment. |
| Mail highlights | See requests, changed plans, deadlines and threads that need a reply. |
| Weather | See conditions and expected changes during an outing or commute. |
| Decisions | Answer questions raised by specialists and inspect the underlying proposals. |
| Money | Review a consequential spending change, upcoming bill or financial goal. |
| Goal progress | Connect an active personal goal to a realistic action today. |
| Day in review | See completed commitments and choose what to carry forward. |

**Dashboard controls (proposed).** Keep a **Cards** button in the Today header on
desktop and mobile, including when every card is hidden. Its menu lists the whole
catalog, including hidden cards. **Show today** adds a card immediately. The default
hide action, **Hide for today**, keeps it off the dashboard for the rest of the
person’s local day. Tomorrow the manager can include it again if it matters.
Each card also has an **Always hide** option in the Cards menu. While it is on,
the manager must omit that card from every morning dashboard and intraday update.
Turning it off makes the card eligible again. Hiding affects only the dashboard;
underlying decisions and notification preferences are preserved. Pin and unpin are
available from each visible card, and pins persist across days. Opening manager chat moves the visible decision queue into chat until the pane closes. The dashboard keeps the saved card arrangement. Manager notes and goals expand downward from a footer disclosure. Supporting agent notes open from the note icon beside the drag handle, in a desktop dialog or mobile drawer. Empty cards use the page canvas with a dotted outline.
A later manager update must preserve the latest user
choices, including edits made after the manager began composing its revision.


```
Now
├── Active: events/tasks currently in progress; next transition and remaining time
├── Next: the single next hard commitment or chosen focus block
├── Remaining today: committed blocks, hard deadlines, and a short, feasible task queue
├── Needs triage: mail, finance, RSVP, approvals, and unscheduled commitments requiring a decision
├── Tomorrow / upcoming: only items worth preparing for
└── Done: collapsed by default; completed tasks, processed mail, and resolved review outcomes
```

- Calculate current time in the displayed timezone; show ongoing multi-hour and all-day events distinctly.
- Separate hard commitments from flexible work. Remaining capacity excludes busy events, protected meals/breaks, travel buffers, sleep/work-hour boundaries, user-reserved downtime, and the unelapsed estimate of each already reserved task; overlapping reservations are unioned so time is never counted twice.
- Capacity defaults to a visible, conservative 9 AM–5 PM local planning window; users can set its start and end under Profile. Meals, travel, buffers, sleep, and protected downtime remain explicit planning preferences to add next. The feature reports rather than rearranges material.
- Each task has an estimate; “plan my day” may schedule only within available capacity and must explain omissions/overload.
- Completion moves an item into Done without losing source or allowing accidental reappearance; reopening is available in the inspector.
- Goals appear as one or two relevant commitments rather than a dashboard. Motives/rewards appear only when useful for follow-through.
- The user can pin blocks, choose a focus task, defer items, start a focus timer, or ask an agent to prepare—not execute—a day plan.
- A desktop/mobile widget and docked overlay present Now, Next, urgent due count, and one capture action. They obey a separate privacy setting.

### 6.3 Mail: unified inbox and safe triage

**Views:** Unified inbox; account inbox; selected mailbox/label; search; categories; priority; needs reply; newsletters; notifications; invitations; sent/drafts/archive/spam/trash; saved smart folders; agent review queue.

**Workflow:**

1. User chooses Unified Inbox or an account. Account identity, mailbox, unread count, sync freshness, and provider capabilities remain visible.
2. Inbox groups messages by selected smart category without hiding chronological and all-mail views. Groups expand/collapse; saved views can filter account, sender, labels, dates, attachment, read state, event/invoice/receipt intent, and agent confidence.
3. Reading a thread exposes contextual actions: mark read/unread, archive, delete, move/label, star/priority, spam/not spam, snooze, create task, create event, extract receipt, unsubscribe, add follow-up, draft/reply/forward, and source links. Actions are provider-aware and disabled with a reason when unsupported.
4. Batch mode exposes the same actions, confirms destructive change count, supports undo where the provider permits it, and writes one auditable material action per affected item.
5. A triage session shows one category or bounded batch, with shortcuts and a visible “done for now” exit. Nothing is auto-archived just because it was read.
6. The agent can propose classifications, labels, archives, task/event drafts, unsubscribe candidates, or reply drafts. The person can approve one, approve a category/rule, edit, reject, or allow safe recurring application.
7. MVP Mail rules use exact deterministic conditions, explicit scope, dry-run results, effective
   date, undo/review behavior, and a kill switch; their shared-envelope confidence threshold stays
   null. Optional server-owned agent classification and scored confidence remain future scope.
8. Briefs cite source threads and distinguish “needs reply,” “FYI,” “deadline,” “event/invite,” “financial,” and “newsletter.”

Mail policy tiers:

| Action | Default policy |
| --- | --- |
| Read, search, summarize, classify | permitted when scoped |
| Apply label, mark read, archive low-risk newsletters | preview first; can graduate to rule-authorized |
| Spam, unsubscribe, delete, bulk move | explicit approval or confirmed per-rule policy |
| Draft | permitted when scoped; never sent automatically by default |
| Send/reply/forward | explicit approval per message or narrowly confirmed rule |

### 6.4 Calendar: time, collaboration, and protected availability

- Day/week/month/agenda views use Sunday-first locale-aware grids, 15-minute marks, exact current-time position, and Today snaps both vertically to now and horizontally to the current date.
- Calendar list is compact and source-based. Standard shadcn checkboxes, count, source color, account grouping, search, show/hide, and bulk visibility presets are persisted.
- Event editor supports local/provider calendar selection, all-day/timed duration, timezone, recurrence, visibility, free/busy, event type, location/map/travel time, conferencing, attachments, notes, reminders, attendees, and RSVP/organizer data.
- Drag, resize, keyboard movement, copy/move between writable calendars, and natural-language creation all show destination/time consequences and rollback provider failures.
- Incoming invitations have an RSVP workflow: accept/decline/maybe, optional response message, event updates, source mail link, and agent-prepared recommendation. External organizer changes surface as a conflict/update, never as a silent local overwrite.
- Availability finds windows across selected calendars while hiding private details. Scheduling links and proposals define duration, timezone, booking windows, buffers, location/video policy, invite policy, expiration, cancellation/reschedule behavior, and conflict avoidance.
- Busy mirroring is relational: one visible source event, one or more destination blocks, privacy mode (busy-only/details), loop prevention, revision reconciliation, and a single audit trail. Generated blocks do not duplicate the source in the unified canvas.
- Time-quality analysis finds no-meal intervals, insufficient buffers, travel conflicts, overload, meeting density, focus-time erosion, and time-zone conflicts. It proposes changes; it never silently rearranges non-flexible events.
- Flexible tasks, habits, focus blocks, meals, breaks, and buffers can be scheduled in an internal planning layer or written to a chosen calendar with explicit busy/privacy behavior.
- Calendar has search, saved calendar sets, focus/out-of-office types, widgets, desktop notifications, and overlay quick-open.

### 6.5 Tasks, Lists, Projects, and Reminders

The 2026-08-12 Task organization foundation is implemented. Tasks is one workspace at `/tasks`:

The [Tasks workspace charter](./tasks-workspace-charter.md) defines how this living ledger and its shipped
surgical operations fit the workspace-stewardship model. It marks maintenance turns, questions and
learning, domain status, advice, and review artifacts as target behavior rather than claiming this
foundation already ships them.

- **Views** are queries and never own records: Today, Upcoming, Scheduled, Completed, Cancelled,
  and Trash. Scheduled means an open Task has reserved time; it is not lifecycle.
- **Lists** are persistent contexts. Every Task belongs to exactly one List. Each person has one
  protected system Inbox, and `/tasks` selects it without putting its generated ID in the URL.
- **Projects** are finite outcomes inside one List. A Task may belong to one Project in that same
  List. Projects and Lists do not nest.
- **Tasks** have only `open`, `completed`, or `cancelled` lifecycle. Deadline (`dueAt`) and reserved
  time (`scheduledAt`) are independent. Availability/Trash is separate from lifecycle.

Selection is linkable and canonical: `view` excludes `list` and `project`; a `project` implies its
`list`; a non-Inbox List uses `list`; Inbox is the parameter-free `/tasks` default. Ordinary
navigation includes only active Lists and active, open Projects. Container moves and terminal or
archive operations return exact conflicts or require revision-bound previews rather than silently
detaching, completing, hiding, or stranding work.

Task create/edit supports List, optional same-List Project, title, notes, `why`, priority, estimate,
tags, deadline, and reserved time. Lifecycle, Trash, and restore are focused actions outside the
content form. Natural-language classification, Task recurrence/occurrences, attachments, bulk
editing, Prompt persistence, time-block synchronization, and focus mode remain future work.

The target product performs a one-time import from external task providers and then treats nohmi as
the authoritative working workspace. The person may explicitly re-trigger a heavily rate-limited
import to collect new external commitments. Re-import uses stable provider identity and bounded
content fingerprints to deduplicate unchanged material, never silently overwrites a task already
owned or edited in nohmi, and surfaces unresolved source conflicts for review. Continuous inbound
ingestion is not the current contract. Bidirectional synchronization with multiple task providers
remains an open future option, not a current goal. Keep **Lists** as the provisional user-facing
name for the long-lived container above Projects because it is familiar and already shipped; do not
adopt **Areas** by default. The naming decision can change later without changing the settled
distinction between a durable responsibility/context and a finite Project.

Reminders remain a separate lightweight compatibility domain and `/reminders` surface today. The
approved target is to model a reminder as delivery behavior attached to a Task or Tracking
check-in, but nohmi must preserve standalone Reminder behavior until Prompt persistence and a reviewed
migration exist. Shared storage does not make Reminders and Tasks one domain.

### 6.6 Tracking, goals, motives, and habits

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
[August ledger design](../implementation/specs/2026-08-12-tasks-and-tracking-ledger-design.md).
The tab keeps the name Tasks. The word "routine" leaves product copy: a repeating personal thing is
a habit, a scheduled moment is a ritual, and a scheduled agent run is an automation.

The [ontology](../implementation/specs/2026-08-12-tasks-tracking-ontology-classification-design.md)
still distinguishes finite commitments from repeated observations. A habit is a Tracker
configured with a target and an optional cue. The model assumes no default streak. A missing entry
leaves the outcome unknown. For example, if someone doesn't log a walk, nohmi cannot conclude that
they skipped it. Goals are evaluative targets that can link to Tasks or habits without containing
them. An optional `why` records immediate motivation.

[User Knowledge](user-knowledge.md) keeps remembered facts, priorities, relationships, circumstances,
preferences, constraints and inferred patterns, including context about goals and motives
used across workspaces. Remembering that someone prefers morning walks does not create a daily
walking habit in Tasks.

Rituals are the morning and evening charts. They show in Today and are edited in Tasks. A ritual
can ask about a habit, but a ritual is not a habit. The Sunday plan and payday are not rituals:
the Sunday plan belongs to the coordinator automation and payday to the Finances automation, and
their results show as decisions on Today.

The habit, entry, check-in and shared goal model, the Habits and Goals views, recurrence, Prompt
delivery, Reminder migration and migration of existing goals and motives remain future work.

#### Morning and evening rituals

**Target (decided December 7, 2026, refined by Cooper on December 8, 2026).** This is target
scope, not shipped behavior. Use the [December 8 interactions](../design/redesigns/rituals/spec.md#decisions-cooper-december-8)
with the [December 13 ownership changes](../knowledge/workspaces/today-and-rituals.md#rituals).

- **Resting card.** A due ritual rests as a card. It never covers the screen and never opens by
  itself; the person opens it when ready. Remove the full-screen takeover and the 30-second
  skip hold.
- **Where it shows.** On iPhone and the web, a due ritual is a card at the top of Today, above
  needs you, and in the workspace that owns it. Nothing floats on the web. On the Mac, a
  floating card is opt-in and off by default; the menu bar dot is the signal.
- **Skip.** One tap with Undo. No confirmation dialog, no hold and no skip count.
- **Snooze.** Removed, from the API too.
- **Streak.** The card shows a quiet streak number. It never warns that a streak will end; a
  skipped or missed day resets it quietly. The 7-day dots strip goes away.
- **Ownership.** Edit the morning and evening charts in Tasks and run them on Today.
  An agent can pre-fill evidence. Only the person checks or skips a step. Sunday planning
  belongs to the coordinator and payday to Finances. Both use decisions outside the charts.
- **Notifications.** Every ritual sends one notification when it becomes due, never a
  follow-up, with a switch per ritual. The morning check-in rides on the morning briefing
  notification instead of sending a second one.
- **Live Activity.** Default to the morning and evening charts on iPhone when enabled.
  A Sunday or payday decision does not start a ritual notification or Live Activity.

**Current implementation (NOH-59, PR #509).** It replaces the earlier full-viewport takeover and
implements part of December 8 decisions 6, 7, 10 and 11
([rituals spec](../design/redesigns/rituals/spec.md#decisions-cooper-december-8)). This describes
the code, not production; release status lives in the [implementation log](implementation-log.md).

- **Web:** nothing floats. A due morning or evening ritual is a resting card at the top of the existing
  Today page; Open shows the steps in place inside the card and Close returns to it. It never
  opens by itself, never traps focus, and other pages show no ritual. After the card's own skip or
  completion, focus moves to the Today content. The explicit ritual preview in Settings keeps its
  full-viewport dialog as a non-recording interim; it is the only full-viewport ritual surface left
  on the web.
- **Mac:** the small floating card in the lower-right corner of the primary display is opt-in
  through the desktop setting `showDueRituals` ("Show due rituals on the desktop"), off by default
  and saved with the other desktop settings. It does not take focus and grows into the checklist
  only when opened. When the setting is off, nothing floats on its own; the same Today card shows
  in the app. The menu bar dot is not part of this change.
- **Skip:** one tap with no dialog. One Sonner toast goes from loading to the confirmed result.
  There is no Undo yet, because the ritual API has no un-skip action.
- **Streak:** the streak number stays, with no warnings. The 7-day dots strip is removed.
- Snooze, the 30-second skip hold and the 72-hour snooze/skip counts are gone from these screens.
  Snooze code paths remain in the server and offline sync until the API removes them.

The browser and desktop use the same account occurrence, revisions, answers, streaks, optional
follow-ups and skip policy. Browser writes require API acceptance and never claim to be queued
offline. Refresh while visible and on focus/reconnection; recheck expiry using server time plus
elapsed monotonic time. Read access denials and session expiry clear private state; read outages
use deduplicated Sonner feedback and retry.

Ritual steps support required or optional participation and everyday, weekday, weekend, or custom
weekday inclusion. Existing steps remain required every day. Resolve inclusion using the ritual's
scheduled local date and profile planning time zone, then preserve the daily snapshot even if settings change. Morning and evening schedules share the profile time zone; they do not expose a separate ritual time-zone preference.
Only scheduled required steps gate explicit completion. A day with no scheduled steps settles
without opening the checklist; an all-optional day still permits voluntary participation.

Each ritual has a configurable default follow-up time (initially noon for morning and 22:00 for
evening). When unfinished optional steps remain, offer an unchecked “Remind me about these later”
checkbox with an editable time. Show Today or Tomorrow explicitly when the chosen time rolls over.
Checking it requests one standalone Reminder per unfinished optional step on completion; leaving
it unchecked records those steps as optional and not done. Completed optional steps never generate
follow-ups. These reminders remain independently editable and completable in Reminders; completing
them does not rewrite the settled ritual's original answers. Deleting ritual history does not
remove independently created reminders.

Reminder creation and completion must be atomic, owner-scoped, and safe to retry. Offline desktop
completion retains the reminder request in its durable queue and does not claim a scheduled
reminder until the API accepts it. If an otherwise valid completion syncs after its requested time,
make the reminder due shortly after acceptance. Expired/conflicting completions retain the existing
explicit recovery flow. Delivery follows the person's existing reminder notification settings and
OS permissions; accepting a reminder is not evidence of a displayed notification.

Show the current ritual's streak at the top of its main checklist. Morning and evening have
separate streaks of consecutive completed scheduled days. Today's pending ritual leaves the
streak intact; skipped or missed scheduled days break it. Optional answers never gate a streak,
and days with no scheduled steps neither add to nor break it. Streaks use retained history;
an unrecorded scheduled day interrupts continuity. For unrecorded dates, use the current weekday
schedule; recorded daily snapshots remain authoritative. Deleting history can reduce a streak.

### 6.7 Finances

Finances should turn the person's authorized financial data and context into visual understanding,
useful predictions, and explorable choices, maintained through agent automation. Its analytical
foundation must make evidence, assumptions, uncertainty, and correction paths inspectable. More
collection or more charts is not the objective; useful understanding and less repetitive work are.
The [Finance intelligence principles](finance-workspace-plan.md#finance-intelligence-and-visual-exploration)
define this target alongside agent-free operation and the [Finance approval policy](../design/pages/finances.md#accepted-direction-approvals-and-finance-activity).

The first complete Finance release follows the [Finance MVP specification](finance-workspace-plan.md).
It includes two-way day-to-day SMS with both Codex and Claude: durable questions and user context,
safe continuation after an agent session ends, and the same manually editable results in the app.
Each advertised host requires separate end-to-end evidence; this is target scope, not shipped
capability. The wider Finance features below remain the master product direction.

- The Finance workspace steward combines the useful methods of a bookkeeper, accountant/controller, financial
  planner, investment analyst, auditor, and coach. Its maintenance turn reconciles and classifies a
  selected period, balances it against budgets and goals, updates income/recurring/cash-flow/wealth
  models, isolates questions, learns from explicit answers and reinforced safe patterns, and
  publishes a period review. Learned knowledge never grants financial action authority.
- Connect Plaid-supported institutions and selected accounts; show connection health, consent, refresh time, duplicate detection, data removal, and the connector's production-cost state. Use synced accounts for new financial records. Keep past imported and manually entered records accessible, correctable and exportable. Label gaps when a source is unavailable.
- Normalize balances, pending/posted transactions, transfers, merchant, location, category confidence, recurring inflow/outflow, account type, investments, liabilities and source-linked adjustments.
- The daily finance queue is: new/uncategorized, low-confidence, split-needed, suspected transfer, recurring/subscription change, unusual spend, bills due, and review-complete. It is never mixed into Today unless it requires a decision.
- Categorization uses provider categories, deterministic merchant rules, and agent suggestions. The user can correct one transaction, apply a rule to matching future items, split transactions, exclude/transfers, tag projects, and review all changed history.
- Budgets support category, flexible, envelope/zero-based optional modes, rollovers, targets, recurring bills/income, cash-flow forecast, safe-to-spend/left-this-month, savings goals, watchlists, net worth, investments, subscriptions, and reports.
- Budget pacing identifies material spending above and below the approved plan. The product
  explains whether the variance threatens an obligation or leaves a stated goal, need, or
  quality-of-life priority unfunded, then lets the person choose what to change.
- The agent may explain and propose categorization/review work under a finance-read scope. The
  Finance steward may provide evidence-backed informational planning, budget, savings, investment, and
  market-context recommendations within the product's approved advisory model. It cannot transfer
  money, trade, pay a bill, file a return, or claim a human professional credential.
- Pending and posted transactions are separate states. Pending categorization is provisional, cannot create durable merchant rules or definitive budget/"safe to spend" claims, and must reconcile against provider removals/replacements before becoming settled data.
- Finance data uses stronger consent, redaction, retention, export/delete, no-notification-content defaults, an explicit warning before sharing with an agent, and a visible last-refresh/provider-freshness indicator.

### 6.8 Agent controls, Reviews, and activity

**Guided setup:** after connecting sources, the Ready step and Agents → Connect an app provide
the deployment's remote MCP URL. Hosted OAuth with plain-language consent is primary; scoped
personal tokens are an advanced local fallback. Each workspace's own Settings explains its actual
read, write, approval, source-scope, and unavailable boundaries while supervising one server-owned
setup plan. Centralized Settings provides a read-only cross-workspace access/readiness overview and
deep-links to those canonical editors. After authentication the target agent
flow calls `get_nohmi_context` and `get_nohmi_setup`, which return the current semantic step,
observed evidence, exact scope, required tools, domain instructions, knowledge requirements, and
approval boundary. The agent inspects a bounded representative sample, asks only unresolved
questions, records proposed knowledge or guidance, previews consequential behavior, and calls the
plan again after every save or signed-in approval. The person handles only unavoidable connection,
genuine preference decisions, and consequential approval. Versioned host skills may document this
flow, but they are never a required install or a parallel source of completion state. Personal
preferences live in User Knowledge rather than in a host skill or conversation memory.

Current domain profiles use one shared envelope for objectives, source meanings, categories,
durable instructions, preferences, status, and version. They are transitional inputs to User
Knowledge, not a complete memory system. Attention items remain outstanding-work records rather
than memory; rules share version, policy, profile/source selection, confidence, and enabled state
while retaining domain-owned conditions, actions, validation, and execution.

**Token/scopes:** new credentials use domain read/write scopes plus audit and bookmark reads. `automations:read` remains a compatibility label for reading the daily brief. `automations:write` is inactive and unavailable on new tokens. Workspace permissions currently apply at the workspace level except where a provider-selected destination is explicitly enforced; the UI must not invent per-source credential controls.
Planned Tracking adds `tracking:read` and `tracking:write` with selected Tracker sources; those scopes are not shipped yet.

**Reviews:** the [workspace Reviews contract](../design/pages/reviews.md) owns the current
presentation: a workspace-scoped dialog or mobile drawer opened from its attention alert,
workspace Settings header, or the **Items needing review** workspace search result. It collects work that explicitly requires the person: questions,
approvals, connector failures, recovery steps, and other Review or Attention items. Results are
cursor-paginated and every action retains domain-owned authority. Informational state, routine
success, and work nohmi can recover automatically do not enter the flow; setup and access
configuration never appear as review work merely because they exist. This supersedes the earlier
Today-owned account-wide `/reviews` queue while keeping the underlying workspace in place.
Legacy workspace decision links enter the scoped flow; `/reviews` and
`/settings?section=reviews` currently fall back to Account. Some notification and agent link
producers still emit those old destinations; the Reviews contract records this unresolved
implementation gap. Do not claim those generated links preserve their requested review target.
The [proposed shared inbox](../design/pages/decision-inbox.md#enter-and-leave-a-review)
extends the scoped flow to support a permitted set of choices across workspaces, including
multi-workspace Texting links. Delivery and authenticated navigation tests remain open.

Centralized Settings is the canonical editor for account-wide identity, security, privacy ceilings,
review bypass, shared notification policy, channel connections/defaults, connected-agent
credentials/scopes, and User Knowledge controls. Workspace-owned sources, maintenance behavior,
notification overrides, rules, learning, recovery, data controls, and domain access posture are
edited in domain-owned settings, reached through the Settings Workspaces group or workspace links.
Each setting has one canonical editor. The centralized cross-workspace overview may
show their effective state, health, override badges, and review counts, but only links to the owning
workspace settings for changes. The accepted [settings architecture](../design/pages/settings-architecture.md)
groups Profile, Connections, Security & access, and Activity log under Account, with Personal,
Workspaces, and App as the other primary groups. Setup, connected agents, signed-in devices, and
workspace access are searchable secondary destinations beneath their relevant parent. Local
feature history remains with the feature; Activity log records audited changes.

Fine-grained per-agent controls over which workspace records or User Knowledge categories may enter
an external model host's context are planned but deferred. Credential scopes, purpose-limited API
results, and existing privacy boundaries govern the initial target; this later control layer must
not block first-party API/MCP capability parity.

nohmi does not own maintenance schedules. External automation platforms are the sole authority for
creating, editing, activating, pausing, and invoking recurring maintenance. nohmi may display a
declared expected cadence, last observed invocation, and overdue or unknown check-in health, but
that metadata never triggers a run. Once invoked, durable behavior is domain-owned and must expose
domain-specific pending, success, reconciliation, and failure state; a client-scheduled prompt is
an invocation mechanism, not the source of workflow logic or completion truth.

The Activity view filters by material, actor, source, result, date, and reversible state. Every event links to the affected material and source evidence.

### 6.9 Texting: the general nohmi inbox

Agent Chat is the coordinator’s channel. Each workspace has one specialist identity
and one channel for runs, chat and replies. Show which connection and run produced each
message. The coordinator can read authorized context and request work. The specialist
checks its own grants. In-app replies work independently of optional verified SMS.

Ask for a preferred agent at onboarding. **Continue with [agent]** opens it for live work.
The chevron offers other connected agents. Preview the minimum context, recheck consent and
keep the draft on failure. Selecting a host grants no new access. Never fall back to metered
inference. These are [target interactions](../knowledge/agents-and-automations.md). Earlier clients offered All plus workspace filters on one conversation.

Texting is a shared conversational channel rather than a fifth workspace. One durable conversation
accepts free-form requests, exact answers, and reversible reviews; its coordinator routes work to
Mail, Tasks, Calendar, Finances, or shared services and combines linked child results into one
coherent response without reproducing domain expertise.

- Inbound messages promptly enqueue durable processing; `maintain_texting` is the manual or scheduled
  catch-up and recovery intent for unprocessed messages, interrupted child work, and uncertain
  delivery.
- Workspace maintenance publishes typed notification intents. The shared notification policy
  decides eligibility once across channels; Texting applies SMS delivery controls and sends one
  outcome sentence, up to three directly answerable questions or exact reviews that reasonably fit,
  and a useful first-party link when additional context or outstanding work requires it.
- Multi-item texts number each question or review and bind those short references to the exact
  message and proposal revisions. Replies identify every answered number; a bare bounded answer is
  accepted only for one unambiguous active item.
- Proactive maintenance SMS defaults to questions and actions only. Routine successful runs stay
  quiet, while a message initiated by the person still receives a response.
- Actionable texts include the useful merchant, sender, event, task, or comparable context. Texting
  converts canonical times into the person's time zone and renders nearby dates as `today`,
  `yesterday`, or `tomorrow` immediately before sending.
- SMS is formal, short, and concise. It may include as many directly answerable questions or exact
  reviews as reasonably fit, with a hard cap of three. If even two would make the text difficult to
  scan, include only one. The accepted target is one unified Reviews link for every multi-item message;
  when more items remain, it summarizes the overflow. Texting does not send separate proactive
  messages per item or workspace.
- A self-contained single question omits the link. Texting adds an exact-item or workspace link when
  that question needs more context or is too long for a reasonable SMS; every multi-item message
  uses the unified Reviews link. This cross-workspace destination remains unimplemented after
  the workspace flow cutover; the [Texting contract](texting-operations.md) distinguishes the
  accepted requirement from the current legacy-link fallback.
- Quiet hours default to 10:00 PM–8:00 AM in the person's current time zone. Proactive maintenance
  texts wait until the window ends unless the person selects `any time`; direct replies to the
  person's messages remain immediate. Multiple deferred items consolidate into one Reviews alert.
- An actionable item is notified once and is not repeated by later maintenance runs. A reminder is
  eligible only after the user-configurable interval, which defaults to 7 days, and only after
  revalidation and deduplication. `Never` disables repeats without hiding the item from Reviews;
  nohmi prefers silence over notification completeness.
- Before the reminder interval, an unresolved item becomes notification-eligible again only when
  its required action or the consequence of acting or not acting materially changes. Changes to
  wording, evidence, confidence, rediscovery, or internal progress alone do not qualify; quiet
  hours and send-time revalidation still apply.
- SMS links require normal nohmi authentication and contain no bearer credential or action
  authority. The accepted behavior is to return the person to the requested review destination
  after sign-in; the current legacy-link fallback to Account does not satisfy that requirement.
- Resolve the preset, workspace and action controls before checking approval across channels.
  Only eligible work can use standing approval. Otherwise require exact review, including
  a bound, unexpired SMS response for supported reversible actions.
- Bypass never widens scopes or permits missing, ambiguous, blocked, unsupported, irreversible,
  credential, scope-changing, or recipient-changing effects.
- Privacy-safe messages retain the entity context required to answer but omit account numbers,
  message bodies, descriptions, and unnecessary sensitive detail unless explicit channel and
  workspace disclosure preferences allow them.
- Global communication defaults govern inbound routing and the shared cross-channel notification
  policy; each workspace inherits them unless the person creates an explicit override. SMS,
  in-app, push, email, and future channels separately control enablement, destination, interaction,
  links, format, and medium-appropriate detail, but cannot create notification eligibility, weaken
  quiet hours or deduplication, widen authority, or exceed the shared privacy ceiling. Workspace
  maintenance guidance remains domain-specific and applies
  consistently across app, API, MCP, scheduled, and SMS-initiated runs.

The target product and architecture contracts are
[`texting and SMS`](texting-operations.md) and
[`ADR 0006`](../architecture/0006-texting-inbox.md). The current transport foundation does not yet
ship general routing, maintenance dispatch, global bypass, or SMS-bound reviews.

### 6.10 Desktop overlay, widgets, notifications, and mobile

The macOS companion implements active cards for timed Tasks and Reminders. Each item's
`activeReminder` flag controls its own compact, persistent, draggable and resizable card. The
first-class **Active cards** Settings destination owns independent account defaults for new Tasks
and Reminders, both initially off; existing items retain their flags. Legacy shared defaults retain
their values during migration. Account defaults are editable on browser/mobile; device controls
save only through the authenticated desktop bridge on that Mac. Tasks and Notifications link here
instead of duplicating editable preferences.

For [shared Projects](../specs/friends-and-shared-projects.md), due alerts and cards follow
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
individual items inactive. Quit, sleep and native-process lifecycle limits below still apply.

This describes source implementation, not a production release or signed-app certification. See
[Desktop background](../design/pages/desktop-background.md) and
[native evidence](../implementation/specs/2026-10-22-active-reminders-native-evidence.md) for delivery
safeguards and the remaining release-equivalence/hardware checks.
The mobile direction is a universal Expo/React Native application with a web target. Shared
screens and domain/API contracts preserve parity; platform-specific presentation is permitted
when needed. The first iOS installation preview precedes authentication and workspace UI migration.
This direction is a target, not a claim of shipped mobile feature parity.

Closing the main desktop window keeps enabled pet, routine presentation, and notification
refresh active in the menu-bar process. Explicit **Quit nohmi** stops that process until the next
launch; it does not create a separate companion that survives Quit. Already scheduled operating
system notifications may still arrive. Setup guides the person through launch at login and
notification permission, reports actual OS approval separately from saved preferences, and
links to recovery when permission or routine delivery is unavailable. Login startup restores
background operation after the person signs in. Sleeping or powered-off computers do not run
interactive routines; wake recovery respects the existing catch-up window.

- The Mac shell supports compact, pinned, always-on-top, click-through-disabled interactive modes, global shortcut, docked sprite/pet, and full-app deep links.
- The sprite has idle, open, unread/pending, error, and reduced-motion states; click opens a compact nohmi panel and click/shortcut closes it. It communicates urgency through a count/quiet animation, never through inaccessible motion alone.
- Widgets on desktop and mobile show selectable blocks: Now/Next, due tasks, unread triage count, finance reviews, habit prompts, and compact calendar. Widgets show private-safe summaries unless the user opts into detail. Apple widgets use a native WidgetKit extension, shared container, and timeline/push update model; the Windows shell and Adaptive Card widgets are deferred. Widgets are glanceable deep-link surfaces, not a second full application, a source of high-sensitivity content, or a real-time alert guarantee; notifications carry time-critical delivery.
- One notification policy evaluates eligibility, urgency, quiet hours, time zone, escalation/reminder behavior, deduplication, aggregation, and source privacy across SMS, in-app, push, email, and future channels. Each channel separately controls enablement, destination/device, interaction, links, format, and medium-appropriate detail; those controls may suppress delivery but cannot create eligibility, widen authority, or exceed the shared privacy ceiling. Calendar/reminder delivery also respects platform permissions and the shared work-item identity across devices and channels.
- PWA and native shell preserve core actions offline, visibly queue local changes, reconcile provider material on return, and show conflict/resolution UI.

## 7. Automation safety and policy engine

### 7.1 Policy vocabulary

- **Allow:** execute without interruption within scope.
- **Preview:** produce proposed changes only.
- **Approve each:** require one approval per material action.
- **Approve batch:** require confirmation of a bounded homogeneous set.
- **Rule-authorized:** execute only when a user-created rule, conditions, sources, and confidence floor match.
- **Blocked:** neither human shortcut nor agent token may perform it through that route.

The existing global review bypass settles eligible reversible actions only when the effective
workspace policy allows execution. Separately registered
operations (such as exact-draft Mail sending, rule activation, guidance and budget activation,
and workspace settings) may use explicit owner-granted `<workspace>:execute` authority together
with enabled bypass. Sending remains irreversible. Existing write grants do not acquire these
execution grants automatically, and unregistered irreversible effects keep their existing denial
or approval requirements. Bypass cannot alter scopes,
source selection, provider capability, reversibility, evidence requirements, or a stronger
approval boundary.

Policies are evaluated by API/domain service, not by web or MCP clients. The policy decision, matching rule, and current scope are audited for every attempted action.

### 7.2 Mandatory safeguards

- Dry run with exact candidate set and predicted mutations.
- Idempotency keys for provider and internal writes; retries never duplicate messages/events/actions.
- Optimistic concurrency on provider revisions and explicit conflict choices: reload, keep remote, retry merge, or create local draft.
- Per-run rate limits, circuit breakers, emergency stop, source/account off switch, and kill switch for each rule.
- Immutable redacted audit record plus secure operational log; no credentials or full mail body in general logs.
- Undo/restore when provider/material permits; otherwise clear irreversible-warning and recovery instructions.
- Approval expiry, notification, reassignment, and no silent timeout-to-allow behavior.
- A content-origin label accompanies tool results and agent context. Any action that can send/share data externally, alter a sensitive provider record, or traverse into a new domain is a high-risk sink: it must be blocked from recipient/parameter selection by untrusted content and show the exact final payload, recipients, sources, and policy reason at approval time.

## 8. Architecture and integration design

The API remains the only domain boundary. Web, desktop, widgets, workers, and MCP use typed API contracts; no client calls providers directly.

```
Web PWA / Tauri / Widgets / MCP hosts
              │ scoped session or PAT
              ▼
API + Domain policy engine ──► Postgres + encrypted credential store + audit
              │                         │
              ├──► job queue/worker ────┤
              ├──► notification service │
              └──► Google / iCloud / Plaid / future provider connectors
```

- Mail retention is the first domain-owned durable execution implementation: stable work identity,
  bounded worker claims, lease recovery, exact provider reconciliation, terminal state, and
  redacted audit/attention observations. Other recurring domains still require a shared durable
  job queue, worker lease/heartbeats, dead-letter handling, and run/event store before reliably
  executing externally invoked recurring work. Those internals may continue accepted runs but do
  not own or originate maintenance schedules.
- Model native domain records separately and expose a typed material-link/source-reference graph above them. A link carries relation type, source reference, ownership, revision/reconciliation state, and policy/audit references; it never makes a provider record and a local note falsely interchangeable.
- Maintain a shared User Knowledge graph above native records. Purpose-bound context assembly
  retrieves only the facts, preferences, inferences, policy, and missing requirements needed for a
  specific workflow; semantic indexes are rebuildable aids rather than truth.
- Maintain provider-neutral connectors with capability discovery. Google uses incremental OAuth and Gmail write scopes only when needed; iCloud uses IMAP/CalDAV and app-specific passwords; Plaid uses Link, webhook/sync cursor, and transaction enrichment.
- Track Calendar and Mail health, last successful sync and recovery independently, even when they
  share a provider account. A failed service must not block a healthy sibling. Temporary failures
  retry automatically; prolonged failures remain visible, and reconnect is reserved for evidence
  that authorization needs renewal. Expose the same scoped health to people and agents.
- Add connector contracts for mail mutations, calendar RSVP/availability, attachments, finance transactions/rules, notification targets, and platform widgets. A capability matrix prevents unsupported controls from appearing enabled. Gmail "delete" means move to Trash unless a provider offers a separately scoped reversible behavior; permanent deletion is never implied by an archive/triage shortcut.
- Build normalized projections with remote ID, version/etag, original timezone, raw encrypted/provider payload reference, and tombstone state. Webhooks are hints; sync is idempotent reconciliation.
- Keep coding-agent skills and host prompts as documentation and invocation aids, never as product
  expertise or personal memory. A consequential run records its domain playbook, policy, and User
  Knowledge revisions.
- Streamable HTTP MCP is an OAuth 2.1 protected resource with protected-resource metadata, audience-bound tokens, incremental scopes, and server-side validation. Local stdio can use a short-lived, revocable environment credential; neither transport trusts client-supplied tool annotations or policy claims.
- Model data classification and encryption keys per material domain; finance requires stricter export/log/context gates.

## 9. Design system and interaction specification

- Use generated shadcn primitives first: Sidebar, Button, Card, Field, Item, Input, Textarea, Checkbox, Switch, Tabs, Dialog/Sheet, Popover, DropdownMenu, Command, Tooltip, ScrollArea, Table, Calendar, Alert, Badge, Skeleton, Sonner, and DataTable patterns where applicable.
- Follow the brand kit with platform system type on native, Geist on web and DM Mono for compact time, date, count and identifier metadata. The default control height is 36px; default text is 14px; shared semantic tokens keep product chrome neutral while semantic and user material may use color.
- Product chrome has no signature hue. Color belongs to semantic state or user/provider material, never a global accent override.
- Shared semantic tokens apply at the document root so portals inherit the same neutral selection and flat focus treatment.
- Appearance preference is account-scoped and offers System, Light, and Dark. System follows `prefers-color-scheme` as it changes; the resolved mode applies at the document root through the same semantic shadcn, sidebar, and application-surface tokens, never through feature-local overrides.
- The visual system is intentionally flat and recessive: use solid, predominantly monochromatic tonal surfaces; no gradients, decorative textures, or elevation shadows. Establish hierarchy through spacing, typography, and clearly different surface tones rather than pervasive hairline borders. Keep borders for controls, focus, and structural boundaries where they materially improve comprehension.
- Native desktop shells may use a restrained semi-transparent outer surface so the product can recede into the operating system. This is an outer-window treatment, never an excuse to blur the interface: dense material canvases, forms, overlays, sensitive content, and error states stay opaque enough for reliable contrast. Reduced-transparency and high-contrast modes retain the same hierarchy with solid surfaces.
- Cards are blocks with `CardHeader`, `CardContent`, optional `CardAction`, and `CardFooter`. Dense material canvases (calendar, mail list) are not gratuitously carded or rounded.
- Repeated rows reserve their action slot even when an action is unavailable. Long names truncate without moving siblings; destructive actions are separated and never wrap unpredictably.
- Every state has loading, empty, error, offline/stale, permission-denied, pending, and success/undo behavior. Keyboard equivalents accompany drag/drop and gesture interaction.
- Calendar and timeline interactions use 15-minute snap with a visible drop guide. No animation may shift sidebar geometry. Reduced-motion disables nonessential overlay/pet animation.

## 10. Accessibility, privacy, and quality requirements

- WCAG 2.2 AA, full keyboard traversal, visible focus that is not obscured by chrome/sheets, semantic headings/landmarks, labels, screen-reader announcements for async changes, target-size minimums, color-independent state, and locale/timezone-aware forms. Drag-only interaction is prohibited; keyboard/form alternatives are required.
- Test desktop, narrow desktop/tablet, mobile web/PWA, signed Mac shell and iPhone. Test multiple accounts, no accounts, long names, provider failure, stale data, read-only material, all policy tiers, and offline reconciliation.
- Encrypt credentials and sensitive application material at rest; redact logs; provide per-domain export, delete, agent-context, notification-preview, and retention controls.
- Support user data portability: export source-linked tasks/reminders/goals/automation audit, delete or disconnect providers, revoke tokens/sessions, and verify data-erasure progress.

## 11. Product measures and research plan

Measure each release with opt-in, privacy-preserving analytics and qualitative testing.

| Outcome | Measures |
| --- | --- |
| Calm daily orientation | time to identify next action, Today task completion, overload warnings acted on, SUS >= 80 |
| Trusted automation | preview-to-approval rate, rule reversal rate, unexpected mutation reports, revoke/stop success |
| Mail effectiveness | triage completion time, archive/label undo rate, false-positive category/rule rate, unresolved reply count |
| Schedule health | protected meal/buffer/focus completion, conflict rate, manual rework after scheduling suggestion |
| Goals and habits | goal/habit follow-through and review completion; never infer wellbeing claims |
| Finance confidence | categorization acceptance/correction, recurring detection correction, review queue age, budget comprehension |

Before each high-impact domain release, test 5–8 representative users on the happy path plus one failure path. Critical tasks must reach >=85% completion, and policy/conflict tasks require 100% comprehension in moderated tests before default enablement.

## 12. Explicit anti-goals

- Do not become a replacement email provider, bank, payment service, clinical therapy product, or general-purpose autonomous agent platform.
- Do not copy provider data into unlinked local clones or ask an agent to screen-scrape the UI.
- Do not hide automation behind “AI did it” language. Evidence, policy, source, and recovery must remain inspectable.
- Do not use gamification, notification volume, or urgency theater to exploit attention. Motives and rewards are optional and controlled by the user.

## 13. Source references

The research basis is recorded in the 2026-07-18 product analysis. Key experience references include [Shortwave automation](https://www.shortwave.com/docs/guides/customize-your-shortwave-settings/), [Spark Smart Inbox](https://sparkmailapp.com/help/manage-your-inbox/customize-your-inbox), [Notion Calendar availability](https://www.notion.com/en-us/help/availability-blocking-and-time-zones?nxtPslug=availability-blocking-and-time-zones), [Fantastical MCP permissions](https://flexibits.com/fantastical/help/fantastical-connector-mcp-for-claude), [Reclaim planning](https://help.reclaim.ai/en/articles/6210740-features-in-reclaim), [Plaid Transactions](https://plaid.com/docs/transactions/), and [n8n execution history](https://docs.n8n.io/workflows/executions/all-executions/).

### Contextual review flow

Reviews open from a workspace attention alert, the actions beside its Settings title, or the
**Items needing review** workspace search result. A shared
responsive dialog/drawer presents one decision at a time, using domain-owned controls and evidence.
Progress shows completed, remaining, and total items. Advance only after the server confirms a
resolution; Later never counts as completion. Reconnection and source repair remain explicit source
operations. The earlier bento queue is retained in code but hidden from navigation. See
[Reviews](../design/pages/reviews.md) for the interaction and compatibility contract.
