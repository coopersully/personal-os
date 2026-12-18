# nohmi master plan, December 2026

- Status: current as of 2026-12-18, main at `45f8e03`.
- Scope: where nohmi is going, where each workstream stands, and what comes next.
- Relation to other plans: `docs/product/master-plan.md` is the original July to September
  requirements plan. Cooper's draft PR 635 maps those requirements into six delivery epics with
  checklists under `docs/issues/master-plan/`. This page is the decision-level summary that sits
  above both.

## North star

A person never has to check. nohmi keeps mail, tasks, calendar and money true, and the few choices
left arrive as yes/no decisions in one place, each with Undo. Every workspace is good enough to be
someone's main app on its own, with no agent. Adding an agent turns the remaining work into
decisions. See [what nohmi is](what-nohmi-is.md).

## Operating rules

- Vocabulary: the [glossary](../product/glossary.md) is the contract.
- One of each: one setup, one Needs you, one decision card, one channel per workspace, one verdict
  function, one UI codebase.
- Works with no agent. Agents add ranking, pre-fill and reasons.
- Agents can do everything a person can, with Undo, and nothing that reaches other people without
  asking.
- Agents merge clean, verified work without waiting on Cooper. See [operations](operations.md).
- Iterate one workstream at a time, from tens of branches, not hundreds.

## Workstreams

The December 13 consolidation set five workstreams plus repository upkeep. Their state on Dec 18:

| # | Workstream | State | Next |
| --- | --- | --- | --- |
| 1 | Foundations: glossary, one UI codebase, migration order, redesign rules | Glossary adopted and now in `docs/product/glossary.md`. Expo conversion of the Mac and web nearly done. 0187 collision resolved through merge order. | Mac hands-on pass, switch signed Mac releases and production web to Expo, retire `apps/web`. Land `shared.md` and the desktop and iPhone redesign specs, or retire them. Update master design 6.6 and 6.9 and the Tasks charter to the glossary. |
| 2 | Today and rituals | Briefing, glance, setup, morning notification, ritual card, Live Activity, Show and Decide steps merged. | Decision card in Decide steps, ritual pre-fill, Today using Calendar's "next event", device verification. |
| 3 | Agents and automations | Registry, shared host, channels, coordinator, onboarding, editable Finance steps, decision stack with Undo, Mail, Calendar and Tasks agents merged. | Sunday plan as a coordinator job, payday as a Finances job, "Continue with [agent]", Finance pack through `load_workspace_instructions`, retire old Finance chat tables. |
| 4 | Finances | PR 578 base merged. Repair and heal tools, transfer pairing, balance checks, upkeep that asks instead of failing. | PR 651 (commitments and protection floor), remaining transfer reviews, iPhone Finances widgets and Siri. |
| 5 | Tasks | Widgets, goals docs and the Tasks agent merged. | Build the four views (Habits, Goals) and slipping alerts; rebase or replace drafts 466, 470, 473. |
| — | Repository upkeep | CI under 5 minutes of job time; main green; Dependabot batch landed. | Lift the reicon and sonner-native pins when upstream fixes ship. |

Mail and Calendar are not separate workstreams now. Their decided designs are built; follow-ups are
on their pages: [Mail](workspaces/mail.md), [Calendar](workspaces/calendar.md).

## Sequence from here

1. Finish Foundations: the Expo switch for Mac and web, and bring the canonical docs in line with
   the glossary. Everything else builds on one UI and one vocabulary.
2. Tasks four views, because habits, goals and the charts now live there and the Sunday plan reads
   them.
3. Coordinator jobs: the Sunday plan and payday, with "Continue with [agent]".
4. Finances accuracy and widgets, then the remaining per-workspace widgets and Siri.
5. Beta readiness for Grant and Jacob: TestFlight builds, invite roles, device verification.

## Done means

A workstream is done when its decided behavior works the same on iPhone, Mac and web, passes the
repository's acceptance contract, and has been seen working on a real device or in production.
Merged code alone is not done. Unproven items are listed in [open questions](open-questions.md).
