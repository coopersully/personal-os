# nohmi glossary

- Status: Adopted as the product vocabulary contract (Cooper, 2026-12-13 and 2026-12-14)
- Source: the December 13 step-back review, decisions 1 and 2. See the
  [decision log](../knowledge/decisions.md#december-13-and-14-step-back-and-consolidation).
- Rule: one word per concept, one definition per word. When a document, screen, tool description or
  agent prompt disagrees with this file, this file wins and the other text is the bug.

Each concept is classified by two questions. Who is it for: the person or an agent? Does it hold
records, or only show them?

## Product and surfaces

| Concept | Definition | It is not | Example |
| --- | --- | --- | --- |
| nohmi | A personal harness. One private home where your mail, time, to-dos and money are kept true, so you look only when something needs you. People and agents both use it: agents act through nohmi's MCP tools, not through Gmail's or a bank's. | A dashboard, a chat app, or a thin layer over other apps | "Nothing needs you. 14 sorted today." |
| Workspace | One of five areas that owns its own records and rules: Mail, Tasks, Calendar, Finances, Notes. Each works by hand with no agent. | Today, Settings, Agent Chat, or a ritual | Finances owns accounts, transactions and budgets |
| Today | The one page that answers "what needs me today, and is everything else fine?" It owns no records. It owns only the briefing order, the morning and evening chart cards and the morning notification. | A workspace or a timeline | Verdict, Needs you (5 max), checklist (3 max), next event, handled for you |
| Verdict | The one-line answer a widget, notification or Siri opens with. Today itself opens on the day in a sentence. | A slogan or a count of unread items | "2 things need you", "You're clear" |
| Needs you | The single list of decisions and attention items waiting on the person, ranked across workspaces. | An inbox of everything new | "Chase needs reconnecting" |

## People's side

| Concept | Definition | It is not | Example |
| --- | --- | --- | --- |
| Ritual | The morning or evening chart: a short, fixed checklist for real life that the person ticks off, like a chore chart. Fixed schedule, no agent needed. An agent may pre-fill it. Edited under Tasks. | An agent's job, the Sunday plan, payday, a task or a reminder | Morning: meds, make bed, look at the first meeting |
| Task | One finite thing you can check off, in exactly one List and optionally one Project. | A habit, a ritual or a notification | "Renew passport" |
| Project | One finite outcome inside one List, made of tasks. Can be shared with friends. | A long-lived area (that is a List) | "Move apartments" |
| List | A long-lived area of responsibility holding projects and tasks. Every person has one Inbox List. | A saved view | "Home", "Work" |
| Reminder | A time with an alert on a task. Not a separate kind of record. | A task type, a ritual | "Call mom at 6" is a task with a ping |
| Habit | Something you want to repeat, with a target and logged entries. Lives in the Tasks Habits view. A slipping habit raises at most one decision a week, never shames, never warns about streaks. | A ritual (a ritual step can log a habit) | "Walk 3 times a week" |
| Goal | Something you want, stated once. One record type, shown where it is used: money goals in Finances, other goals in Tasks with the work behind them. | A task, a budget line, or a separate Finance goal | "Save $10k for a car by June" |
| Progress | The page in each workspace that compares its last weeks with your own usual. See [Progress](progress.md). | A score, a streak, how far a goal is | "You usually finish 8 tasks a week" |
| Friend / shared Project | A person you invite into one Tasks Project, who sees only that Project. Social actions stay human-only. | Shared workspaces or households | Two roommates on "Move apartments" |
| Memory (User Knowledge) | What nohmi and agents know about you: typed, sourced, correctable and deletable. | Goals or rules. Agent memory is never authority | "Paid twice a month, on the 1st and 15th" |
| Bill | Something you are charged for on a schedule and still pay: rent, phone, insurance, a subscription. Setup and Finances explain it in these words. See [how nohmi finds bills](finance-bill-detection.md). | Groceries, eating out, a card payment, a transfer | "Phone, every month, next Jan 5" |
| Pay | Money you earn and can count on coming again. | A refund, bank interest, a transfer, money from a friend | "Paycheck, every 2 weeks" |

## Agent side

| Concept | Definition | It is not | Example |
| --- | --- | --- | --- |
| Agent | An AI the person connects (Claude, Codex or another host) that works inside nohmi through MCP with the scopes they granted. Each workspace has at most one, with one name and one channel. | Part of nohmi's servers. nohmi has no model of its own | "Finances" posting in the Finances channel |
| Automation | Any recorded, scheduled, repeated run that uses nohmi, alone or with the person's other tools (Notion, Slack, anything the agent can reach). It runs in the agent's host. nohmi keeps the record: when it ran, what it did, what it learned and what it is waiting on. | Something the person opens; a ritual | "Every Friday, copy my finished tasks into my Notion journal" |
| Upkeep | The recommended automation nohmi publishes for each workspace. You subscribe and it always pulls nohmi's latest instructions, with your edits on top. It keeps that workspace true and posts status, questions and decisions to the workspace's channel. Replaces "maintenance", "stewardship" and "routine" in product copy. | A screen | Categorize new transactions, file mail, close finished tasks |
| Coordinator | The recommended automation that reads every workspace channel and combines them into one agent you talk to (Agent Chat). It ranks Today, keeps the decision stack, decides across workspaces and prepares the Sunday plan. Texting reaches it too. | The old "manager" dashboard or a workspace | "Your flight moved and your 9:00 task is now impossible" |
| Channel | A workspace's single conversation, where its agent, its runs and the person talk. Agent Chat is the coordinator's channel. | Several chats per workspace | The Finances channel |
| Device | One of the person's own computers, watched by a small reporter that calls out to nohmi. | A place they are signed in, which is a sign-in; a phone | The Mac Mini on Settings, Devices |
| Cloud storage | An account where the person keeps files, such as iCloud, Google or Dropbox, linked so nohmi can say how full it is. | A Connection, which feeds Mail or Calendar; a Device | Dropbox on Settings, Cloud storage |
| Reporter | The small program on a device that sends its vitals and carries out the few things the device's own settings allow. | A terminal, or a way into the device | It clears one saved list of files after a yes |
| Sunday plan | The coordinator's weekly job: Tasks picks what, Calendar picks when, the coordinator refines, and the result arrives as decisions. | A ritual | "7 cards for next week" |
| Kept | What came in during a month, less what went out. Money moved to savings or investments is still kept. Shown on Months in Finances. | Net worth change, which also holds what markets did | "You kept $5,703 in July" |
| Payday | The Finances upkeep job that runs when a paycheck lands and proposes where money goes. | A ritual | "Move $200 to Car fund?" |
| Continue with [agent] | The split button that hands live work to the person's preferred agent. The chevron lists other agents. Onboarding asks for the preference. | An in-app model chat | "Continue with Claude" |

## Decisions and attention

| Concept | Definition | It is not | Example |
| --- | --- | --- | --- |
| Decision | A yes/no card with the suggested answer in the question, Yes in the workspace's color, and Undo. Lives in that workspace's decision queue and always shows as a stack, never a vertical list, on [one shared card](../design/decisions.md). | An open question, a notice or a form | "File it under Subscriptions?" |
| Question | Something only the person can answer in words. Asked rarely, always with a proposed answer, closed after 14 days with a stated assumption. Never "provide the missing detail" without a real question. | A decision with a guess you could tap | "Is this Venmo from Sam rent?" |
| Attention item | A notice that something changed or broke, with an owner and a one-tap repair. Becomes a Needs you row. | A decision | "Chase needs reconnecting" |
| MCP / tools | The typed way agents act on nohmi, with the same rules as the app. Aim for the same records and actions within granted scopes. Human-only steps stay with the person. | A separate permission model | `create_task`, `maintain_finances` |

## Retired words

| Word | Use instead |
| --- | --- |
| routine | automation (agent side), habit (repeat for you), ritual (morning or evening chart) |
| maintenance, steward, stewardship (in product copy) | upkeep |
| manager | coordinator |
| host, inbox upkeep, Manage Mail (in product copy) | "add an agent" |
| Tracking area | the Tasks Habits view |

Engineering names such as `workspace-stewardship.md`, `maintain_finances` or `finance_maintenance_*`
stay until a planned migration renames them. Do not add new ones.

## Rubric for any new feature

1. Who is it for? If the person opens it, it is a page, a ritual or a decision. If only an agent
   runs it, it is upkeep inside an automation.
2. Where does the result live? The workspace that owns that kind of record owns it. Agents read
   authorized sources and write only their own. Mail can only offer one, and the person’s yes creates it.
3. Does it work with no agent? It must. Agents add ranking, pre-fill and reasons on top.
4. Is it one of each? One setup, one Needs you, one decision card, one channel per workspace, one
   verdict function. A second copy is a bug.
5. Is it the same on every device? Same records, same order, same words on iPhone, Mac and web.
   Only the chrome differs.
6. Would you miss it? If not, it does not ship as a default.
