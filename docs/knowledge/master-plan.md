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
| 3 | Agents and automations | Registry, shared host, channels, coordinator, onboarding, editable Finance steps, decision stack with Undo, Mail, Calendar and Tasks agents merged. | Sunday plan as a coordinator job, payday as a Finances job, "Continue with [agent]", Finance pack through `load_workspace_instructions`, retire old Finance chat tables. |
| 4 | Finances | Finance base merged. Repair and heal tools, transfer pairing, balance checks, upkeep that asks instead of failing. | [PR #651 — Commitments and protection floor](https://github.com/coopersully/personal-os/pull/651), remaining transfer reviews, iPhone Finances widgets and Siri. |
| 5 | Tasks | Widgets, goals docs and the Tasks agent merged. | Finish the four views, including Habits and Goals, and slipping alerts. Reconcile the [three Tasks drafts](../issues/master-plan/standalone.md#what-counts-as-underway). |
| — | Repository upkeep | CI under 5 minutes of job time; main green; Dependabot batch landed. | Lift the reicon and sonner-native pins when upstream fixes ship. |

[Mail](workspaces/mail.md) and [Calendar](workspaces/calendar.md) already have their
December design foundations. The [standalone comparison](../issues/master-plan/standalone.md)
proposes further work in both. Verify those journeys before claiming parity.

## Sequence from here

1. Finish Foundations: the Expo switch for Mac and web, and bring the canonical docs in line with
   the glossary. Everything else builds on one UI and one vocabulary.
2. Tasks four views, because habits, goals and the charts now live there and the Sunday plan reads
   them.
3. Connect the coordinator’s Sunday plan, Finances’ payday job and “Continue with [agent]”.
4. Finances accuracy and widgets, then the remaining per-workspace widgets and Siri.
5. Beta readiness for Grant and Jacob: TestFlight builds, invite roles, device verification.

## Done means

A workstream is done when its decided behavior works the same on iPhone, Mac and web, passes the
repository's acceptance contract, and has been seen working on a real device or in production.
Merged code alone is not done. Unproven items are listed in [open questions](open-questions.md).
