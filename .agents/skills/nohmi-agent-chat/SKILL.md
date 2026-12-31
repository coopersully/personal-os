---
name: nohmi-agent-chat
description: Design, build or review nohmi agent chat, per-workspace agent channels, agent identity, upkeep automations and their subscriptions, and how agents reply asynchronously in the app or by SMS. Use when touching Agent Chat, Messages, Texting, automation hosts, routine setup, or anything an agent says to the person.
---

# nohmi agent chat

Apply the repository [tracking lifecycle](../../../docs/engineering/work-context.md#mandatory-tracking-lifecycle)
to assigned durable work; pure discussion creates no tracking work. Design changes also follow
[`nohmi-feature-design`](../nohmi-feature-design/SKILL.md) and the
[design principles](../../../docs/design/principles.md).

## What agent chat is for

nohmi has no agent of its own and never will. The person's own agents (Claude, Codex and others,
on their own subscriptions) do the reasoning; nohmi supplies the data, memory, workflows and tools.
Agent chat is where the person and those agents talk: one place to ask for anything, answer an
agent's questions, approve exact proposals, and see what was done.

It is a conversation, not a dashboard. Every message an agent sends should either report a result
or ask one concrete thing, and link to the exact record in the app when there is more to see.

## How it works today and where it is going

| Topic | Rule | Source |
| --- | --- | --- |
| Shipped shape | Agent Chat is the first-party conversation with the configured orchestrator. Messages is one account-level view with All and per-workspace filters. In-app messages get in-app replies; SMS is optional and separate. | [master-design §6.9](../../../docs/product/master-design.md), [texting-operations](../../../docs/product/texting-operations.md) |
| Per-workspace channels (decided December 4, 2026) | Each workspace has one channel. Every automation, manual run and chat about that workspace posts there as **one identity** (for example "Finances"), with a small label showing which run or connection sent each message. Several automations never mean several voices. | Cooper's decision, recorded in [master-design §6.9](../../../docs/product/master-design.md) |
| Open question | Whether the shared main Agent Chat stays alongside the workspace channels, and whether channels are separate places or filtered views of one conversation. Do not decide this in code; raise it. | Same |
| Identity | One identity per external agent account, with a generated name and avatar. Grouping is display only; it never merges authority, schedules or grants. | [agent-accounts](../../../docs/product/agent-accounts.md) |
| Routing | A request in chat is routed to the right workspace, and child results come back as one reply that reports every success, failure and open question exactly. | [master-design §6.9](../../../docs/product/master-design.md) |

Every chat is one design, built from `apps/mobile/src/components/chat`. Before changing how one looks or
behaves, read [chat](../../../docs/design/chat.md).

## Automations and subscriptions

- Each workspace has one **upkeep automation**: an on/off switch, a version (nohmi's official
  automation, or the person's edits on top of it), when it runs, and readable stages and rules.
  The person subscribes to the official version by turning it on, and can edit it like a shortcut.
- One routine per workspace in the person's own Claude or Codex, not one combined routine; a
  combined run makes the agent worse.
- **The external host owns the schedule.** nohmi never creates, edits or runs a recurring schedule.
  It stores the declared cadence and last check-in to show health, and points the person to the
  host to change it. See [automation hosts](../../../docs/product/automation-hosts.md) and
  [workspaces: external scheduling](../../../docs/product/workspaces.md#external-scheduling).
- The saved prompt is a thin bootstrap that loads current server instructions at each run. Domain
  procedure, memory and rules live in nohmi, never in the prompt.
- Background on the automation design: the December 4 "Upkeep automations" design
  (levels Watch / Suggest / Act on my rules / Act and tell me; stages Sync, Sort, Plan, Ask,
  Report). Treat it as direction, not shipped behavior.

## Replies are not instant

Agents run when their host wakes them: on a schedule, on a routine trigger, or when a message
arrives and the routine is invoked. A reply can take seconds or the length of a cycle (often an
hour). Design for that honestly:

- Show the person's message as delivered immediately, then a calm, truthful waiting state, such as
  "Finances replies on its next run, around 3 pm," never a fake typing indicator.
- Never imply a reply is coming if no routine is connected or replies are not enabled; say what is
  missing and link to setup.
- Questions and reviews outlive the session that asked them. An answer given hours later must still
  bind to the exact question, and the next run picks it up.
- Routine successful runs stay quiet. Message the person only for results they asked for, questions,
  approvals, failures, and a short summary when they chose to get one.

## Message rules

- Lead with the result or one concrete question. At most three numbered questions or reviews in one
  message; each reply names the numbers it answers.
- Every ask is a yes or no with the recommended answer first, or a swipe-card stack in the app.
  A rare unavoidable multi-way choice follows the
  [principles](../../../docs/design/principles.md#3-make-every-decision-a-boolean): two to four
  numbered options, one recommended.
- Say what was inspected, proposed, changed, could not change, and why. "Done" only for a confirmed
  result. No "the AI decided."
- Use the person's time zone and "today", "tomorrow", "yesterday" for nearby dates.
- Include the useful context (merchant, sender, event) and a link to the exact record.

## Review checklist

1. Does every message come from the workspace's single identity, with the run shown only as a label?
2. Is waiting shown honestly, with no promised reply when nothing will wake an agent?
3. Does the schedule stay with the external host, and the procedure stay in nohmi?
4. Is each ask answerable in one tap or one short reply?
5. Is anything here deciding the open main-chat question without Cooper?
