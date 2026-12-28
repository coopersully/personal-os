# What nohmi is

Consolidated from the December 2026 project conversations. Dated statements are Cooper's unless
marked otherwise. Vocabulary follows the [glossary](../product/glossary.md).

## In one sentence

nohmi holds your mail, tasks, calendar and money in one place, keeps them true, and only asks you
when something needs you.

Approved copy variations (Dec 5): Plain, as above. Concept: "a personal harness". Bold: "a digital
exoskeleton".

## Product priorities (Dec 18)

Make every workspace a primary app first. Then use upkeep and a shared decision inbox
to simplify it. People and authorized agents can inspect and export original data at any time,
trace every action and run periodic checks for omissions and mistaken classifications.
The [delivery plan](../issues/master-plan/README.md) tests both journeys against the same records.

The [accepted defaults](../product/master-plan.md#accepted-product-decisions--december-18)
keep one app with selectable workspaces. People can adjust their own upkeep, restrict what
crosses workspaces and see how stored knowledge affected an action. Preserve original data
by default until the person changes retention or erases it.

## The idea (Dec 3)

- A layer between you and the model that makes the model hyper context-aware, and that brings
  everyday tools into the AI era, so people become power users of their own lives.
- Concrete over abstract. Cooper uses nohmi for mental brain space, projects, to-dos, goals, and
  budgeting with spending alerts.
- Your private data, yours to use however you want. No lock-in.
- Built for agents as much as for people, through MCP. Good defaults for non-technical people,
  granular controls for power users. Agents act as much or as little as you want.

## Layer and destination (Dec 3)

nohmi is both. It holds all of your data and is how you interact with it. Agents use nohmi's MCP
tools, not Gmail's MCP, and people stop opening the Gmail app. The same holds for every workspace.

It aims to rival proactive agents such as Claude Duet, and it can also be the MCP server someone
plugs into Duet. nohmi has no model of its own. It uses the person's own Claude or Codex
subscription.

## Who it is for

- Built for everybody, but Cooper first.
- Beta order (Dec 3): Cooper, Grant (co-builder, most excited about Calendar, mobile-first),
  Jacob (first outside tester, Finances only), then Maddie later. Feedback goes in Discord.
- "A community project Cooper happens to own." Open source, no business model until after the
  beta (Dec 5), equity talk deferred.
- Hosting stays on the Mac Mini for now, and Cooper uses the iPhone app daily. Neither is a gap.

## The shape of the product

- Five workspaces own records: Mail, Tasks, Calendar, Finances and, since December 25, Notes.
- Today sits above them and answers "what needs me today, and is everything else fine?"
- Memory (User Knowledge) is what nohmi knows about you.
- Friends can share a Tasks Project.
- Texting and Agent Chat reach the coordinator.
- Every workspace follows the same pattern (Dec 5, from the Mail redo in PR 440):
  1. A short onboarding.
  2. A smart, consolidated app that needs no agent.
  3. Agent features hidden until you "add an agent". Then the workspace turns into yes/no
     decisions and prioritization.
- One automation system for every workspace (Dec 3 and Dec 13): a recommended upkeep automation
  per workspace that you subscribe to or edit, each with its own agent and channel, plus a
  coordinator that combines them into one agent you talk to. See
  [agents and automations](agents-and-automations.md).
- Chat is the interface for now. Ship a product first, then refine.

## Foundation choices (Grant call, Dec 3)

- Small, refined product that grows, not a vague version of every workspace.
- Finances goes first: clearest acceptance criteria and a real tester.
- One UI codebase on Expo, mobile-first; web, iPhone and Mac share logic.
- Nothing required. Defaults exist, but people can turn anything off.
- Tactile: haptics, small sounds, satisfying check-off animations.
- Grant's test for every feature: what do you actually want to know, and how much effort will you
  spend to find out?

## Design principles

The canonical rules are in [docs/design/principles.md](../design/principles.md) and the
[brand kit](../design/brand-kit.md). The short version:

- Every feature should feel inevitable. Benchmark the best apps in the category (Superhuman, Gmail
  and Notion Mail for Mail; Reminders and Todoist for Tasks; and so on), keep what they do well,
  and denoise the person's life.
- Rethink each product's purpose from the ground up before polishing screens (Dec 8).
- Make every decision a pre-filled yes or no. Decisions always show as a stack, never a vertical
  list (Dec 8).
- Never style a card's left edge decoratively: no accent bars or borders (Dec 8).
- Minimal copy. Every sentence and word should feel inevitable (Dec 3).
- Never ask the person for "the missing detail" without asking a real question (Dec 8).
- MCP tools are as good an interface as the UI and never show less (Dec 15).
- Calm: the person should not feel the need to check. No unread counts.
- Brand (Dec 5): "native calm" in the product (system face, Geist on web, flat bold italic
  lowercase n tile, workspace colors for identity only) and "paper" on the website (serif wordmark,
  warm paper, photography).

Design research essays behind these rules are in
[docs/design/research/](../design/research/README.md). Their proposed rules are not adopted into
`principles.md` until Cooper says yes.

## What nohmi is not

- Not a dashboard you check. It is quiet until something needs you.
- Not a manual budgeting app. Finance data comes only from synced accounts. Typing is for fixes
  (Dec 5). Keep prior records available under the [Finance contract](../product/finance-workspace-plan.md).
- Not a model. It never trains on your data and has no model of its own.
- Show every agent action and offer Undo for reversible changes. Anything that
  reaches other people asks first.
