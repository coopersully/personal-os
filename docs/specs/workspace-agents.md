# Workspace agents and the coordinator

**Approved**

- Written December 8, 2026. Cooper answered every decision the same day.
- Scope: one hourly upkeep agent for each of Mail, Tasks, Finances and Calendar, plus a
  coordinator agent set up during onboarding and shown on Today.
- Builds on: the December 4 per-workspace channel decision in
  [master design 6.9](../product/master-design.md), the
  [`nohmi-agent-chat` skill](../../.agents/skills/nohmi-agent-chat/SKILL.md), the
  [design principles](../design/principles.md) and the December 7 Today decisions (PR 502).

## Goal

Every workspace has one agent with one name, one channel and one hourly automation. What the
agent does each hour belongs to the workspace. Setting one up is the same few steps everywhere.
A coordinator agent sits above them, keeps Today honest and ranked, and is where the person
talks to nohmi as a whole.

| Agent | Each hour it… | Its channel | Seen on |
| --- | --- | --- | --- |
| Mail | Works toward the person's inbox goal (inbox zero by default): files into lists, prepares replies, flags what needs them | Mail channel (shipped) | Mail, Today |
| Tasks | Adds to-dos found in Mail as cards, closes out tasks that evidence shows are done, asks about stale ones | Tasks channel | Tasks, Today |
| Finances | Finance upkeep: sync, categorize, bills found in Mail, budget pace, questions | Finance channel | Finances, Today |
| Calendar | Adds events found in Mail, finds conflicts between events, task times and dates in Mail, day checks | Calendar channel | Calendar, Today |
| Coordinator | Reads every workspace's state, ranks Today with a reason per row, keeps one yes/no decision stack, passes requests to workspace agents | Main Agent Chat | Today at a Glance |

## Who owns what

Several agents read the same Mail and touch the same day. To keep them from doing the same job
twice, every kind of thing has exactly one owner, decided by **where the result lives**.

| Thing found | Owner | Example |
| --- | --- | --- |
| Something to answer, file or archive | Mail | "Reply to Sam about the lease" stays a Mail decision, not a task |
| Something to do with no fixed time | Tasks | "Renew passport" becomes a task card |
| Something an open Mail decision is already about | Mail, as an offer on that decision | “Set a reminder for the day before?” for a form due before an appointment |
| A deadline | Tasks, as a due date | "Form due Friday" becomes a task due Friday |
| Something at a time that was agreed or given | Calendar | Invite, flight, dinner booking, "call at 3 on Tuesday". Calendar never picks the time itself. |
| Money: a bill, receipt, charge or missing account | Finances | Card statement, Venmo request, new subscription |
| A clash in time: two events, an event over a task's slot, a Mail date against the calendar | Calendar | "Dentist overlaps your 2:00 call" |
| Which tasks get time this week | Tasks picks what, Calendar picks when, coordinator may refine | Sunday plan |
| Which workspace could use a hand | Coordinator, at most one a week; that workspace’s agent asks | [Progress](../product/progress.md) |
| Ranking across workspaces, and anything that fits no owner | Coordinator | Today's order, "your flight moved and your 9:00 task is now impossible" |

Rules that keep it clean:

- **Read anything, write only your own.** Any agent may read another workspace's records it has
  scope for. It writes only its own records and cards.
- **One owner per Mail message and kind.** A Mail message can yield at most one card per owner,
  using the existing once-per-message rule. A flight confirmation can give Calendar an event and
  Finances a charge, because those are different kinds; it never gives Tasks a duplicate.
- **Mail offers, and only a yes creates.** Decided by Cooper on December 31: a Mail decision asks for
  what finishes it. It can offer a reminder ahead of a deadline, a task or an event in place of a reply.
  Nothing exists until the person says yes. Tasks can't offer the same message again
  (`suggest_task_from_mail` refuses), and Mail can't offer what Tasks already asked. A plain Mail
  decision leaves the stack once the person took the same message's to-do through Tasks. Anything
  without a Mail decision is still found by its owner on its own run.
- **Cross-workspace asks go through the owner's channel.** If Calendar notices a missing task, it
  asks Tasks with a specialist request, not by creating the task.
- **The coordinator never acts inside a workspace.** It ranks, explains and routes.

## What exists on main (December 8)

The pieces exist, but each workspace built its own copy.

| Piece | Shared today | Duplicated per workspace |
| --- | --- | --- |
| Schedule record | `automation_host_schedules` | Each workspace adds its own scope-set exception to `automationHostScheduleSchema` (Finance `finances:maintain`, Mail `isManagedMailHostScopeSet`, Tasks in PR 466) |
| Registration | — | `automation-host-service.ts` (Finance, app-created), `mail-host-service.ts` (agent self-registers), `tasks-host-service.ts` (PR 466, copy of Mail) |
| Instructions | — | `load_finance_host_instructions` (one long string), `load_mail_host_instructions` (list of steps), Tasks bootstrap text |
| Channel | `workspace_chat_messages` + `workspaceChat()` already keyed by workspace | Only Mail uses it. Finance has its own nine `finance_conversation_*` tables. |
| Coordinator | `/v1/manager/*` conversation, specialist requests, `today:publish` | Built for the superseded manager dashboard |
| Today | Glance payload (PR 505) | Cross-workspace ranking and the decision stack wait for "an agent is added" |

Mail's December 4–7 pattern is the one to keep: the workspace works with no agent; the person's
agent registers itself; agent surfaces appear only after it does; one channel; yes/no cards with
Undo.

## Design

### 1. One registry, each workspace owns its logic

A `workspaceAgents` registry in `packages/domain` lists each agent:

- key: `mail`, `tasks`, `finances`, `calendar`, `coordinator`
- the permissions it needs; one connection may hold them for every agent
- its instruction pack: ordered steps, versioned, written by that workspace
- its maintain tool, if any (`maintain_mail`, `maintain_finances`, later `maintain_calendar`)
- its default cadence (hourly) and default level

The schedule validator checks scopes against the registry instead of one exception per
workspace. Adding Calendar is one registry entry plus its pack.

### 2. One registration path

One service replaces the three copies: `register_workspace_agent { workspace, hostSurface,
hostAutomationId, trigger }`, called by the agent on its own connection, the way Mail works now.
Owner-only disconnect, revoked grants read as revoked, audit as `<workspace>.agent.*`.
`register_managed_mail_host` and `register_tasks_host` stay as thin aliases until clients move.

Finance's app-created path stays for the beta and gets a registry entry; nothing Jacob uses
changes.

### 3. One instruction loader

`load_workspace_instructions { workspace, scheduleId, expectedVersion }` returns the pack for
that workspace with the person's overlay applied (step off, reworded, own step added). The
bootstrap prompt is the same for every workspace except its name. Finance's long string is split
into steps with a test that the rendered text is unchanged.

The person's overlay (Finance first, PR #614):

- Stored per person and workspace in `workspace_agent_step_overlays` with a version for
  optimistic saves. Only the signed-in person writes it (`PUT /v1/finances/agent-steps`); agents
  read the same rows through `get_finance_agent_steps`, so MCP never shows less than the app.
- Default steps can be turned off or reworded; the person can add up to five steps of their own,
  appended in order. Text is capped at 1,000 characters and titles at 80, which keeps the largest
  pack under the 20,000-character receipt limit.
- The person's wording is fenced in `<person_step>` tags behind a guard sentence: it never
  authorizes financial effects, approves a change, widens scopes or overrides nohmi's checks, and
  a locked step wins any conflict. The locked steps' own "never authorizes" wording is unchanged.
- Locked steps cannot be turned off or reworded: `chat` (Chat handshake and the rule that text
  never authorizes effects), `connection` (binding to the original schedule and honest host
  state), `maintenance` (the only supported start/continue/resume path and its anti-evasion
  rules) and `budget` (owner approval of each budget activation). Rewording them could break the
  hourly protocol or blur who approved what. The renderer ignores stored changes to them too.
- Without an overlay the pack is byte-identical, and the overlay does not change
  `FINANCE_HOST_INSTRUCTION_VERSION`; the served receipt records the exact text, overlay included.

### 4. One channel per workspace

`workspace_chat_messages` is the channel. `process_workspace_chat { workspace, ... }`
generalizes `process_mail_chat`: claim pending messages once, reply as the workspace's name,
with a label for which run answered. Finance chat moves onto it now (decided December 8).

### 5. The coordinator

The coordinator is the existing manager, renamed for people as "nohmi". It registers like a
workspace agent with key `coordinator` and scopes `today:read`, `today:publish` and read access
to the workspaces it may see. Each hour it:

1. Reads each workspace's status, channel and open cards.
2. Ranks Today's "needs you" rows with one reason each and publishes them.
3. Builds the single yes/no decision stack from every workspace's cards.
4. Answers the main Agent Chat, passing workspace work to that workspace's channel through
   specialist requests.

It never acts inside a workspace itself; workspace agents do. Until a coordinator is registered,
Today uses its fixed ordering (December 7 decision).

It registers with `register_workspace_agent { workspace: "coordinator", ... }` and loads its
instructions with `load_workspace_instructions` on a connection that
holds `coordinatorHostScopes`. It has no workspace channel and runs no workspace maintenance. It runs
every hour, three times a day or once a day, as the person chose. The grant includes Reminders read because Today combines Tasks and Reminders. A live
registration permits queuing specialist requests without granting claim, answer or workspace writes.
Instruction loading includes up to eight recent messages per channel as separate, untrusted
excerpts (500 characters each). Reading them never claims a delivery. Finance excerpts may
be incomplete until its owner finishes the history copy, and new Finance messages reach the
channel through a durable outbox drained every 30 seconds (migration 0229).

The coordinator reads `get_today_glance` and supplies `ranking` to `publish_today_dashboard`
with its schedule ID and a reason for each visible row ID in priority order. The daily layout
stores the order. Glance applies it only to the same set of live rows on the same planning day
while the registration remains authorized. The optional decisions list includes all live yes/no
rows from the current sources, including those below the five-row limit. The main Agent Chat is still answered by the texting
reply routine until that routine folds into the coordinator.

### 6. Setup

The same four steps everywhere:

1. The workspace works by hand with no agent.
2. **Turn on** shows what the agent does and never does, where it runs and how often. Claude opens with
   the request typed in; Codex gets it to paste.
3. The agent creates its own scheduled task, tells nohmi, and does its first run in that chat. See
   [turning an agent on](../product/automation-hosts.md#turning-an-agent-on).
4. Agent surfaces appear. The first run's questions arrive as yes/no cards.

The coordinator is the first agent, set up during first-run onboarding (decided December 8).
Its first message in the main chat offers each workspace agent that isn't set up yet as a one-tap
row, so connecting Claude or Codex once leads into every other agent.

Shipped first (slice 6): Today setup asks "Let Claude or Codex keep Today in order?" right after the
day and opens the coordinator's turn-on page, and the "You're set up" screen offers one row for each agent not yet
added (nohmi, Mail, Finances, Tasks, Calendar). `GET /v1/today/setup` reports which agents are
added. The main-chat message follows when the coordinator
answers the main chat itself; today the texting routine still does.

### 7. The Calendar agent (slice 9)

The Calendar agent registers with `register_workspace_agent { workspace: "calendar" }` on a
connection that holds `calendarHostScopes`: Calendar read and write, Mail read, Tasks read
and Reminders read. A broader connection is accepted since December 25, so its instructions, not the
grant, keep it to Calendar. It loads its pack with `load_workspace_instructions` and answers the Calendar channel through
`process_workspace_chat { workspace: "calendar" }`. Its label is "Calendar agent" and it speaks as
`calendar`.

- **Events from Mail.** `add_calendar_event_from_mail` adds one private event per Mail message.
  The registered agent supplies the agreed time and evidence kind (ticket, booking, registration
  or explicit acceptance). Ask in the Calendar channel if the time or source is unclear. The server
  checks the live grant, owned message, enabled Mail account and active Calendar setup at dispatch.
  Setup must allow automatic additions for that evidence kind and name a writable local calendar
  as the default. The event omits notes, attendees, conferencing and recurrence. It sends no
  invitations and writes to no connected provider.
  The event, Calendar channel post and `calendar_agent_events` receipt (migration 0230) commit
  together. The receipt links the message, evidence, registration and Undo
  (`undo_calendar_agent_event`, `POST /v1/calendar/agent/events/:id/undo`). A retry returns the
  receipt. A second message matching the destination, title, start and end returns the existing event.
  After a rename, reschedule, move, deletion or Undo, a retry of that second message returns a
  conflict without revealing the first receipt.
  Undo requires the original private local revision and no linked blocks. For an edited event,
  published block or older receipt committed separately from its event, review the event in
  Calendar. A separate receipt cannot prove the original event revision.
  This action relies on the agent’s assessment. It does not verify organizer identity, booking
  revisions or the time against attachments.
- **Clashes.** `surface_calendar_conflict` asks about one clash between events, tasks, reminders
  and Mail messages once (keyed by the set of items) as a Calendar channel post linking them. The
  pack raises clashes in pairs, so grouping the same items differently cannot ask twice. It leaves
  out reminders and the person's own repeating prompts, such as a check-in or a daily log. With
  `move`, for an event the person owns on a nohmi calendar with no attendees, it is also a Calendar
  schedule proposal in the decision stack; a yes moves it and reaches no one else. Without a move
  the person answers in the channel.
- **Reaching other people.** Invites and responses are asked in the Calendar channel first; the
  pack forbids sending, accepting or declining anything.
- **Sunday plan.** Pack v2 reads the Tasks agent's picks with `list_week_task_picks` and proposes
  a slot for each in its run report and when asked in the Calendar channel. It never creates or
  schedules tasks. The week plan below turns times into schedule decisions.
- The person sees the agent, the setup message and "Added for you" with Undo on iPhone at
  `/calendar/agent`, offered from "You're set up".

### 8. The Tasks agent (slice 8)

The Tasks agent registers with `register_workspace_agent { workspace: "tasks" }` on a connection
that holds `tasksHostScopes`: Tasks read and write, Mail read, Calendar read and Reminders
read. A broader connection is accepted since December 25, so its instructions, not the grant, keep it
to Tasks. It loads its pack with `load_workspace_instructions` and answers the Tasks channel through
`process_workspace_chat { workspace: "tasks" }`. Its label is "Tasks agent" and it speaks as
`tasks`. It is built on the registry and shared host, not on PR 466's copied host service.

- **To-dos from Mail.** `suggest_task_from_mail` offers one to-do or deadline from one Mail
  message as a yes/no card; nothing is added until the person says yes. The message must be the
  person's, one card per message, a retry is the same card. A yes adds the task with where it came
  from in its notes.
- **Close-out on evidence (decision 1).** The agent should call `close_out_task` only for a
  direct Mail confirmation or completed reminder for the exact action. Ask if unsure. The
  service checks the open task's revision and ownership, and requires assignment to the owner
  in an actively shared Project. It checks record ownership and age, and reminder completion.
  Matching the action, occurrence and remaining steps still requires agent judgment. An elapsed
  Calendar event cannot close a task. Historical receipts still support replay and Undo.
  Each close-out posts once in the Tasks channel with links to the task and evidence and Undo
  (reopen). The agent never deletes a task. A reversed agent close-out or a recorded manual
  reopen prevents another close-out, even with fresh evidence. The service checks only whether
  a human `task.reopened` event exists for this owned, eligible task, including reopens by a
  shared Project member. It reads no audit snapshots. A manual reopen without an agent receipt
  can be detected only while its audit event survives. Deleting the actor’s account removes
  their audit entries.
- **Stale tasks.** `ask_about_stale_task` asks once per task revision, as a card and a channel
  post, either "Drop it?" (a yes cancels it) or "Move it to <date>?" (a yes moves the due date).
  No keeps it. A card whose task changed shows as expired and an answer to it writes nothing.
- **Sunday plan (decision 6).** `plan_week_tasks` records up to 15 picks for a week and posts
  them in the Tasks channel; `list_week_task_picks` (Tasks read, so Calendar can call it) returns
  the eligible picks in order with reasons, priority, deadlines and nullable estimates. Keep the
  latest-week read for older clients. The coordinator requests an explicit Monday in the person's
  planning zone. An unknown estimate stays unknown. Omit closed, reserved, unavailable and
  blocked tasks. Include shared work only for its current assignee with active access. Keep
  shared titles and links out of the persistent personal channel. A declined slot suppresses
  that task revision for the slot's week in the assignee's planning zone.
- **The week plan.** `GET /v1/today/week-plan` combines the picks for the exact week with free time
  and returns the cards already asked, the next suggested times and every task left out with its
  reason. Without picks it uses due dates, then priority, then age, so it needs no agent.
  `prepare_week_plan` turns the suggestions into ordinary Tasks schedule decisions: at most seven a
  week counting answered ones, within half of the free time, on the person's day up to 8 PM. Tasks
  in shared Projects are left out until a card can settle a time for its assignee. Yes schedules
  the task and rechecks that the time is still free. No calendar hold is written; a task with a
  time counts as busy in the plan.
- **Who prepares it.** The person can at any time from "Plan your week" in Tasks. The coordinator
  prepares a week once, from Sunday noon through Tuesday, with its registered `scheduleId`. The
  person can skip a week or turn Sunday planning off. The plan sends no push, text or email.
- **Reservation handoff.** The existing weekly item supplies `pickId` and `pickRevision`. Each
  pick carries `taskId`, `taskRevision` and `readinessRevision`. Until the prerequisite reader is
  connected, a null readiness revision permits manual review only. Before writing a hold, Calendar
  must recheck authority and lock the List, Project and task in Tasks order. In that transaction
  call `checkWeekPick` with the intended week and the selected preview. It locks the weekly item
  and task, then locks existing proposals for the task and planner in ID order before rechecking
  declines. New proposal creation must take the same task lock first. Calendar still needs to
  integrate that lock and the hold check before enabling automatic reservations. The prerequisite
  reader must lock the selected dependency set in reserve mode. A mismatch stops only that hold.
  Calendar owns availability, the hold and its confirmation.
- **Answers and Undo.** The person answers cards in the app (`POST
  /v1/tasks/agent/items/:id/answer`) or through `answer_tasks_agent_item`; the Tasks agent's own
  grant is refused. An answer is undone only by whoever gave it within `DECISION_UNDO_WINDOW_MS`,
  and only while the task is as the answer left it: Undo of an added task puts it in Trash, of a
  drop reopens it, of a move restores the old due date, of a no brings the card back. A close-out
  Undo has no window; the agent may undo one when the person says in the channel it isn't done.
- `tasks_agent_items` (migration 0237) holds cards, close-outs and weekly picks, each kept once by
  a per-person key. `list_tasks_agent_items` and the app list every waiting card and the 50 most
  recent handled items.
- iPhone: "Add the Tasks agent" on "You're set up" opens `/tasks/agent`: share the setup message,
  disconnect, the waiting cards as one decision stack with Undo in the Sonner toast, and "Closed
  for you" with Undo.

## Build order

Each slice is a stacked PR. Calendar and Tasks slices were held as drafts until Cooper lifted the
hold on December 17; both merge after normal review.

| # | Slice | Changes for people |
| --- | --- | --- |
| 1 | This spec | None |
| 2 | Registry and scope check from the registry; Finance and Mail entries | None |
| 3 | `register_workspace_agent` and `load_workspace_instructions`; Mail moves onto them | None |
| 4 | `process_workspace_chat`; Mail moves onto it, then Finance chat moves from its own tables onto it | Finance chat becomes the Finance channel |
| 5 | Coordinator entry, registration, hourly instructions, Today ranking and decision stack | Today ranks with reasons once added |
| 6 | Coordinator in first-run onboarding, offering each workspace agent | One setup step leads into every agent |
| 7 | Finance pack split into steps behind the shared loader | None |
| 8 | Tasks on the registry (supersedes PR 466's host), close-out with evidence and Undo | Tasks agent |
| 9 | Calendar entry, pack and `maintain_calendar`: events from Mail, conflicts across events, tasks and Mail | Calendar agent |

## Open decisions

1. **Tasks close-out. Decided December 8: yes.** The Tasks agent may complete a task by itself
   when evidence shows it is done, with Undo and a line in "handled for you". It still asks
   with a yes/no card for every other change. This changes PR 466, which forbade any change
   without a yes.
2. **Finance chat. Decided December 8:** move it onto the shared channel now.
3. **Coordinator is the main chat. Decided December 8: yes.** Workspace channels are separate
   places.
4. **Coordinator setup. Decided December 8:** first-run onboarding, before any workspace agent.
5. **Calendar and times from Mail. Decided December 8.** Calendar adds an event by itself only
   when Mail shows a time that was agreed or given (an invite, a booking, "see you at 3 on
   Tuesday"), with Undo. It never picks a time on its own, and it asks before anything that
   reaches other people, such as answering an invite.
6. **Sunday plan. Decided December 8.** Tasks picks which tasks, Calendar picks the slots, and the
   coordinator may refine the combined plan before it reaches the person. Built as the week plan in
   section 8.

## Tracking

Linear is full, so slices are tracked in [workspace agents: issues](workspace-agents-issues.md).
