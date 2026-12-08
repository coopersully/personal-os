# Workspace agents and the coordinator

**Draft**

- Written December 8, 2026. The open decisions at the end wait on Cooper.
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
| Tasks | Suggests tasks, closes out tasks that evidence shows are done, asks about stale ones | Tasks channel | Tasks, Today |
| Finances | Today's Finance upkeep: sync, categorize, budget pace, questions, chat | Finance chat | Finances, Today |
| Calendar | Conflicts, day checks, Sunday planning proposals | Calendar channel | Calendar, Today |
| Coordinator | Reads every workspace's state, ranks Today with a reason per row, keeps one yes/no decision stack, passes requests to workspace agents | Main Agent Chat | Today at a Glance |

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
- exact scope set it registers with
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

### 4. One channel per workspace

`workspace_chat_messages` is the channel. `process_workspace_chat { workspace, ... }`
generalizes `process_mail_chat`: claim pending messages once, reply as the workspace's name,
with a label for which run answered. Finance chat moves onto it after the beta (see Open 2).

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

### 6. Setup

The same four steps everywhere:

1. The workspace works by hand with no agent.
2. "Add an agent" shows one message to paste into the person's Claude or Codex.
3. The agent creates its own hourly routine, registers itself, and posts its first message in
   the channel.
4. Agent surfaces appear. The first run's questions arrive as yes/no cards.

The coordinator is added at step (d) of Today setup ("add an agent"), and its first message
offers each workspace agent that isn't set up yet as a one-tap row.

## Build order

Each slice is a stacked draft PR. Calendar and Tasks slices stay drafts and are never merged.

| # | Slice | Changes for people |
| --- | --- | --- |
| 1 | This spec | None |
| 2 | Registry and scope check from the registry; Finance and Mail entries | None |
| 3 | `register_workspace_agent` and `load_workspace_instructions`; Mail moves onto them | None |
| 4 | `process_workspace_chat`; Mail moves onto it | None |
| 5 | Coordinator entry, registration, hourly instructions, Today ranking and decision stack | Today ranks with reasons once added |
| 6 | Coordinator in Today setup step (d) | "Add an agent" on Today |
| 7 | Finance pack split into steps behind the shared loader | None |
| 8 | Tasks on the registry (rebases PR 466), close-out with evidence (draft) | Tasks agent |
| 9 | Calendar entry, pack and `maintain_calendar` (draft) | Calendar agent |

## Open decisions

1. **Tasks close-out. Decided December 8: yes.** The Tasks agent may complete a task by itself
   when evidence shows it is done, with Undo and a line in "handled for you". It still asks
   with a yes/no card for every other change. This changes PR 466, which forbade any change
   without a yes.
2. **Finance chat.** Keep Finance's chat tables until the beta settles, and move them onto the
   shared channel later? Recommended: yes.
3. **Coordinator is the main chat.** The main Agent Chat becomes the coordinator's channel, and
   workspace channels are separate places. Recommended: yes.
4. **Coordinator setup.** Added at Today setup step (d), not in first-run app onboarding.
   Recommended: yes.
5. **Calendar starts at Suggest.** Calendar changes reach other people. Recommended: yes.

## Tracking

No issues yet. Slices are split into GitHub Issues once the open decisions are answered.
