# Agents and automations

The structure Cooper set on Dec 13, the decisions that led to it, and what is built. Vocabulary
follows the [glossary](../product/glossary.md). The approved engineering spec is
[docs/specs/workspace-agents.md](../specs/workspace-agents.md).

## The model (Cooper, Dec 13)

- **Automation:** any recorded, scheduled, repeated run of an external agent that uses nohmi plus
  any other tools (Notion, Slack). The agent runs in the person's Claude or Codex. nohmi keeps the
  record of each run.
- **Upkeep:** each workspace has one recommended automation you subscribe to. It always pulls
  nohmi's latest instructions. It has its own agent and its own channel for status, questions and
  decisions.
- **Coordinator:** another recommended automation. It combines the workspace channels into one
  manager you talk to, the way a project chat sits over its threads. It shows on Today and is set
  up first, in onboarding.
- **Sunday plan:** a coordinator job that prepares a weekly plan from the other channels, goals and
  workspaces, then talks it through with you.
- **Rituals:** separate. The morning and evening chart is a hard-coded checklist, not an
  automation.

## Who owns what (Dec 8)

Agents' purposes must not overlap. The owner is the workspace where the result lives. Agents read only granted sources and write only their own workspace’s records.
See [upkeep by workspace](../product/workspace-stewardship.md#upkeep-by-workspace)
for proposed actions, evidence and escalation. Multiple authorized hosts retain one
workspace identity. The external host owns scheduling.

| Agent | Owns | Notes |
| --- | --- | --- |
| Mail | Answers and filing | Inbox-zero or the person's own goal; lists. Never creates tasks or events. |
| Tasks | To-dos and deadlines | Suggests tasks found in Mail as cards. Closes a task itself when evidence shows it is done, with Undo. Asks about stale tasks. |
| Calendar | Fixed-time items and every time clash | Use agreed times from Mail. Tentative local holds are separate. Move flexible private blocks only within opt-in windows or after acceptance. Offer Undo and ask before contacting others. Finds conflicts across mail and tasks. |
| Finances | Money | As built: sync, categorize, pace, alerts, review batches. Owns payday. |
| Coordinator | Ranking and leftovers | Ranks Today, keeps the decision stack, prepares and refines the Sunday plan (Tasks picks what, Calendar picks when). |

## Decisions in order

- Dec 4: one routine per workspace in the person's Claude or Codex, not one combined hourly run,
  because a combined run makes the agent worse.
- Dec 4: each workspace has one channel. Every automation, manual run and chat for it posts there
  as one identity (for example "Finances"), with a small per-run label.
- Dec 8: one hourly agent per workspace, each owning its own logic, plus the coordinator.
- Dec 8: the Finance chat moves into the shared Finance channel now. The coordinator's channel is
  the main Agent Chat. The coordinator is the first agent set up in onboarding.
- Dec 8: coordinator first; retire Finance's old chat tables later.
- Dec 13: the model above. Sunday plan and payday leave rituals (they had been made rituals on
  Dec 9; superseded).
- Dec 13: live planning happens in the person's own agent through a "Continue with [preferred
  agent]" split button. Real-time chat inside nohmi would need the paid API, because a Claude
  subscription cannot power another app's chat. Routine triggers start a new session per message
  and are capped, so they suit decisions and status, not live conversation.
- Dec 17: aim for agent parity. Track owner-only approvals as capability gaps.
  The [current execution policy](../engineering/workspace-agent-capabilities.md#authority)
  governs each action until a separate change is approved.
- Dec 24: one connection to nohmi serves every agent, instead of one connection per agent with exactly
  its permissions. Each run is held to its own agent by nohmi's instructions and host checks. **Turn on**
  walks the person through setup, and says on only once their app has really done it.
- Dec 24: the Agents page also shows and creates the person's own automations. They start read only, and
  never send, pay or delete. See [the rules](../product/automation-hosts.md#the-persons-own-automations).

## Upkeep design details (Dec 4 doc)

- Each automation has on/off, a version (official, or edited on top so nohmi's updates still
  arrive), when, priorities, and stages: Sync, Sort, Plan, Ask, Report.
- December 18 replaced the proposed global autonomy choice with a shared preset,
  per-workspace overrides and capability controls. [Effective autonomy](../product/workspace-stewardship.md#effective-autonomy)
  governs each action. A personal step can run in Watch only when verified read-only.
  Beta users edit their own automations within granted workspaces. Experimental actions
  require separate access.
- Step kinds: nohmi step (locked, verified), agent step, rule, and "your step" (host connectors
  such as Notion, unverified).
- Shown as readable stages and rules, editable like Apple Shortcuts with better UX.
- Review happens on swipe cards with Undo.

## Built (as of Dec 18)

All merged to main:

- Agent registry (PR 527), shared host service with Mail on it (528), channels with author kinds
  and record references (529), Finance chat copied into the Finance channel (530), coordinator
  registration and Today ranking (531).
- Onboarding that offers to add nohmi to Claude or Codex (606), Finance steps shown (607) and
  editable with locked core steps (614).
- Mail on the shared workspace chat (615) and showing which agent answered (630).
- Shared swipe decision stack for Today and Finance (613) with a two-minute Undo (631).
- Finance chat delivered to the channel through an outbox (632) and stored in the shared channel
  (642). The old Finance conversation table is a frozen archive; its drop is gated (see
  [docs/issues/pr-finance-chat-retire.md](../issues/pr-finance-chat-retire.md)).
- Calendar agent (633) and Tasks agent (641).
- Agents may execute their own transfer-pair previews under review bypass (612) and record
  categories the person says out loud as the person's decision, with Undo (610).
- MCP parity: agents see everything the app shows, including every blocker at once (594, 602, 604).

## Still open

- Serve the Finance instruction pack through `load_workspace_instructions`.
- Web screen for upkeep steps.
- Cross-workspace queue on the decision stack.
- The coordinator's offer message in main chat, once the coordinator answers main chat.
- Retire the old Finance chat tables (gated contract drop).
- "Continue with [agent]" split button and the preferred-agent onboarding question.

The [Sunday plan](../issues/pr-week-plan.md) and [payday](../issues/pr-payday.md) are built.
