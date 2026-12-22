# nohmi master plan, December 2026

The [December 18 comparison](../issues/master-plan/reconciliation.md) connects the five
workstreams below to the [master requirements](../product/master-plan.md) and
[six delivery epics](../issues/master-plan/README.md). Use this page for priorities,
the glossary for meaning and the epics for remaining tasks and acceptance. Implementation
status is a snapshot of main at `c193d15b4`.

## North star

First make each workspace the primary app for its domain, usable by hand. Then reduce
routine work through authorized upkeep. Bring the remaining choices to one decision inbox.
Make every action auditable. Give the person and authorized agents on-demand access to
original records, exports and correction history. See [what nohmi is](what-nohmi-is.md)
and [the acceptance contract for data access](../product/master-plan.md#auditability-and-access-to-your-data).

## Accepted direction

Use the [December 18 defaults](../product/master-plan.md#accepted-product-decisions--december-18)
across all five workstreams. One app supports any authorized subset of workspaces. Ship the
four direct journeys, the cross-workspace decision flow, full audit and export and verified
iPhone, Mac and web experiences together for the first complete release. Outlook and Microsoft
Entra registration are deferred. Track nohmi.xyz and Apple signing in [operations](operations.md).

## Operating rules

- Vocabulary: the [glossary](../product/glossary.md) is the contract.
- One of each: one setup, one Needs you, one decision card, one channel per workspace, one verdict
  function, one UI codebase.
- Works with no agent. Agents add ranking, pre-fill and reasons.
- Aim for tool parity within [granted authority](../engineering/workspace-agent-capabilities.md#authority).
  Keep human-only actions with the person, ask before reaching others and show what can be undone.
- Agents merge clean, verified work without waiting on Cooper. See [operations](operations.md).
- Iterate one workstream at a time, from tens of branches, not hundreds.

## Workstreams

The December 13 consolidation set five workstreams plus repository upkeep. Their state on Dec 18:

| # | Workstream | State | Next |
| --- | --- | --- | --- |
| 1 | Foundations: glossary, one UI codebase, migration order, redesign rules | Glossary adopted and now in `docs/product/glossary.md`. Expo conversion of the Mac and web nearly done. 0187 collision resolved through merge order. | Mac hands-on pass, switch signed Mac releases and production web to Expo, retire `apps/web`. Land `shared.md` and the desktop and iPhone redesign specs, or retire them. Verify the glossary in clients, tools and prompts. |
| 2 | Today and rituals | Briefing, glance, setup, morning notification, ritual card, Live Activity, Show and Decide steps merged. | Decision card in Decide steps, ritual pre-fill, Today using Calendar's "next event", device verification. |
| 3 | Agents and automations | Registry, shared host, channels, coordinator, onboarding, editable Finance steps, decision stack with Undo, Mail, Calendar and Tasks agents merged. The coordinator prepares the Sunday plan. Finances asks payday questions. | "Continue with [agent]", Finance pack through `load_workspace_instructions`, retire old Finance chat tables. |
| 4 | Finances | Finance base merged. Repair and heal tools, transfer pairing, balance checks, upkeep that asks instead of failing. | [PR #651 — Commitments and protection floor](https://github.com/coopersully/personal-os/pull/651), remaining transfer reviews, iPhone Finances widgets and Siri. |
| 5 | Tasks | Widgets, goals docs and the Tasks agent merged. | Finish the four views, including Habits and Goals, and slipping alerts. Reconcile the [three Tasks drafts](../issues/master-plan/standalone.md#what-counts-as-underway). |
| — | Repository upkeep | CI under 5 minutes of job time; main green; Dependabot batch landed. | Lift the reicon and sonner-native pins when upstream fixes ship. |

[Mail](workspaces/mail.md) and [Calendar](workspaces/calendar.md) already have their
December design foundations. The [standalone comparison](../issues/master-plan/standalone.md)
proposes further work in both. Verify those journeys before claiming parity.

## Sequence from here

Run the [eight domain chats](../issues/master-plan/README.md#sequence-and-handoffs)
in parallel. The order below governs integration. Each domain can start its direct path
and test against shared examples while dependencies are being built.

1. Establish restricted roles, audited access, stable decision identities and the Expo
   destination. Prove shell parity before switching Mac and web.
2. Deliver the four standalone journeys. Connect Tasks’ four views, charts and scheduling
   inputs. Verify Finance accuracy before surfacing a verdict.
3. Integrate the coordinator’s Sunday plan, Finances’ payday choices and agent handoff
   into the shared inbox. Exercise interruption settings and recovery.
4. Verify widgets, Siri, full exports, restore and restricted invitations on release builds.
   Verify TestFlight and real devices before beta admission.

## Done means

A workstream is done when its decided behavior works the same on iPhone, Mac and web, passes the
repository's acceptance contract, and has been seen working on a real device or in production.
Merged code alone is not done. Unproven items are listed in [open questions](open-questions.md).
