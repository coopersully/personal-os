# What changed when the knowledge base landed

[Knowledge base](../../knowledge/README.md) · [Product requirements](../../product/master-plan.md) · [Delivery checklists](README.md)

[PR #652 — Consolidate nohmi knowledge into a docs knowledge base](https://github.com/coopersully/personal-os/pull/652)
merged into [main at c193d15b4](https://github.com/coopersully/personal-os/commit/c193d15b45c3a31a5c4b431bafb695bec8e9a647).
This December 18 review uses the merged version, including the final corrections on synced
financial data, automation edits, shortcut limits and CI. The merge changed documentation.
The implementation comparison starts from the [preceding main revision](standalone.md#what-counts-as-underway).

**Both plans agree on the product.** Mail, Tasks, Calendar and Finances must each work as
someone’s primary app. Upkeep should remove routine work and bring the remaining choices to
one place. The [glossary](../../product/glossary.md) defines the terms. The [decision log](../../knowledge/decisions.md)
dates the changes. The [original requirements map](README.md#reconcile-the-original-plan)
keeps the thirteen areas traceable. Check off delivery only with evidence.

## Five workstreams, six delivery epics

Use the [workstreams](../../knowledge/master-plan.md) to sequence releases. Use the six epics to
find a task and its acceptance journey. A shared check lives with one owner even when several
workstreams need it.

| Workstream | Delivery owners | Integration check |
| --- | --- | --- |
| Foundations | [Product completion](06-product-completion.md) F5–F8 and [Personal intelligence](05-personal-intelligence.md) I1, I6–I8 | Start with shared vocabulary, Expo routes, grants, action history and data access. Rehearse upgrades before retiring either client or schema. |
| Today and rituals | [Intelligent planning](03-intelligent-planning.md) P5, P9–P10, [Communication](04-communication.md) M2–M3, M9–M10 and [Personal development](02-personal-development.md) D3 | Use one glance and one stack. A chart can log a habit once. A repair stays visible without adding a decision. |
| Agents and automations | I3–I5, I9, M4, P4, F4 and each workspace’s upkeep checks | Register once. Verify channel, instruction revision, grants, handoff, receipts and the agent-free fallback. |
| Finances | F1–F3, F9–F12, M8 and D4 | Follow an alert to its bank posting, correct a category and reconcile the export. A money goal keeps one identity. |
| Tasks | [Commitments](01-commitments.md) C1–C9, D1–D6 and P4 | Verify all four views, shared Projects, reminders and Sunday planning without creating a second Tasks agent. |
| Repository upkeep | [Operations](../../knowledge/operations.md) and F7 | Keep CI, dependency pins and deployment evidence with their owners. Record release blockers in the affected journey. |

Mail and Calendar have no separate December workstream. Run M1, M5–M8 and P2–P3, P6–P8
before declaring their standalone journeys complete. Start independent tests early. Integrate
the shared foundations first, then the Tasks inputs for Sunday, automation handoffs, Finance
accuracy, devices and beta access.

## What each document set added

| The merged knowledge base supplied | The draft supplied |
| --- | --- |
| [Dated decisions](../../knowledge/decisions.md), [thread outcomes](../../knowledge/threads.md), [timeline](../../knowledge/timeline.md) and an adopted vocabulary | A [pinned source register](sources/README.md), imported branch plans, supersession rules and incremental checks for all six epics |
| [People and beta order](../../knowledge/what-nohmi-is.md#who-it-is-for), [platform constraints](../../knowledge/platforms-and-design.md) and outstanding live verification | [Nineteen reference products](standalone.md), proposed missing workflows and paired tests of the same job by hand and with upkeep |
| Ownership of agents, charts, questions and the preferred-agent handoff | [Workspace upkeep](../../product/workspace-stewardship.md#upkeep-by-workspace) with evidence, permissions, cross-workspace handoffs and failure cases |
| One stack, one shared glance and a short daily briefing | [Ranking and grouping](../../design/pages/decision-inbox.md), stable counts before truncation, deep links, interruption rules and a worked morning |
| Private data ownership, access through tools and Undo | [Every action accounted for](../../product/master-plan.md#auditability-and-access-to-your-data), including reads, failures, raw exports beyond page limits, recurring audits and corrections |

The product priorities and full audit and access requirements are user decisions. The exact
ranking, example copy, competitor-inspired features and timing targets are proposed designs.
They still need implementation and user testing.

## Conflicts and resolutions

| Where the accounts differed | Direction to use and where to test it |
| --- | --- |
| The older plan offered manual ledgers and the draft added OFX intake. The [December Finance decision](../../knowledge/workspaces/finances.md#decided) uses synced accounts. | F2–F3 use synced balances and postings. Early signals remain provisional. Preserve legacy history, corrections, independent statement checks and complete export. “Spent this month” includes pending amounts less refunds. Close from posted records only. |
| Older Finance text required a person for every budget change. Agent parity language could also imply unrestricted action. | Apply the [approval policy](../../design/pages/finances.md#accepted-direction-approvals-and-finance-activity). Owner review is the default. Explicit bypass still needs current grants, evidence and the exact revision. Record who approved and acted. Social actions remain human-only. |
| Earlier designs allowed custom rituals and Sunday and payday templates. Some summaries assigned both jobs to the coordinator. | P4–P5 keep morning and evening charts in Tasks and Today. The coordinator prepares Sunday with Tasks and Calendar. Finances starts payday on confirmed pay. Preserve answers and skips without duplicate alerts. |
| The draft counted some questions and repairs as decisions and offered a compact list. | M3, M9–M10 and P9–P10 separate [four kinds of work](../../design/pages/decision-inbox.md#count-the-right-kind-of-work). Only reversible yes/no cards enter the stack. Closing a 14-day question records uncertainty and grants no authority. |
| Older chat text left the main channel undecided. Multiple authorized connections could appear to be multiple agents. | I3, I9 and M4 give the coordinator Agent Chat and each specialist one channel with run attribution. Layer personal edits over the subscribed instructions. Host choice never expands access. |
| The older stale-task card asked whether to keep a task. The draft asks whether to move it. | C9 binds the action to its wording. No on “keep active?” moves to Someday with Undo. No on “move to Someday?” leaves it active. Neither deletes the task. |
| A 36-hour Finance freshness assumption and general quiet hours conflicted with the source policy and morning alarm. | P9 uses the [glance service](../../../apps/api/src/today/glance-service.ts) limit of 24 hours or earlier source warnings. M2 tests the enabled morning briefing separately from ordinary alerts. |
| The merged open questions called the Tasks charter and §6.6 obsolete. | The [charter](../../product/tasks-workspace-charter.md) and task model already describe four views. The old ritual subsection needed correction. C and D still require real client evidence for Habits and Goals. |

## What the branches actually cover

Of the [28 original heads](sources/README.md#source-register), **12 merged, 13 closed without
individual merges and three remain open** at this check. A closed branch can contribute through
a replacement. Verify the receiving change before counting an outcome.

- [PR #628 — Consolidated site, Dream, Plaid, cards and reconciliation](https://github.com/coopersully/personal-os/pull/628)
  and [PR #627 — December dependency batch](https://github.com/coopersully/personal-os/pull/627)
  cover overlapping branches. Count each effect and migration once.
- [PR #641 — Tasks workspace agent](https://github.com/coopersully/personal-os/pull/641) and
  [PR #642 — Shared Finance channel](https://github.com/coopersully/personal-os/pull/642)
  landed. Reuse their registries and channels. F4 still needs evidence before the old tables can go.
- [PR #646 — Same-day transfers and round-ups](https://github.com/coopersully/personal-os/pull/646)
  and [PR #650 — Ask for missing Finance facts](https://github.com/coopersully/personal-os/pull/650)
  landed. F1 and F12 test remaining ambiguity, coverage and overrides.
- [PR #638 — Expo Settings](https://github.com/coopersully/personal-os/pull/638),
  [PR #639 — Compose and draft protection](https://github.com/coopersully/personal-os/pull/639),
  [PR #640 — Expo item reviews](https://github.com/coopersully/personal-os/pull/640) and
  [PR #647 — Mac loads Expo](https://github.com/coopersully/personal-os/pull/647) advance F5.
  The demo pass, signed release, live web switch and Vite retirement still need evidence.
- [Task onboarding, daily checklist, Sunday planning and Finance estimates](standalone.md#what-counts-as-underway)
  remain assumptions. If any flow drops, return it to C1, C9, P4 or F1 respectively.
  Keep the shared agent and coordinator ownership even if the older drafts land unchanged.

**Later on December 18**, Cooper approved [workspace autonomy, beta editing and irregular-pay defaults](../../product/master-plan.md#accepted-product-decisions--december-18).
One app serves selectable workspaces. Outlook and its Entra registration are deferred.
Track the remaining shortcut allocation and verification in [open questions](../../knowledge/open-questions.md).
The delivery plan authorizes no rollout or cleanup.

## Integration risks found in domain review

The [parallel delivery map](README.md#sequence-and-handoffs) assigns the checks below.
This is a static comparison of the December 18 plan with main at `c193d15b4` and the
[assumed incoming work](standalone.md#what-counts-as-underway). Recheck each difference
after integration. A proposed test is still open until it passes on the receiving branch.

| Input | What to keep | What must change |
| --- | --- | --- |
| [PR #466 — Task onboarding](https://github.com/coopersully/personal-os/pull/466) | Apple copy, onboarding and card behavior | Main uses migration 0187 for the morning briefing and already has snapshot 0019. Port the flow onto 0237 Tasks agent items. Never replay or renumber the obsolete suggestions migration. Preserve card links, responses and previews. |
| [PR #470 — Daily checklist](https://github.com/coopersully/personal-os/pull/470) | Checklist and widget entry points | P9 must collect every eligible page before limiting rows. A missing coordinator rank cannot erase decisions. Exclude the complete need set from the checklist. |
| [PR #473 — Sunday planning](https://github.com/coopersully/personal-os/pull/473) | Opt-in, manual holds and skip history | Reuse the Tasks week handoff. Replace the extra scheduled template with the coordinator’s week identity. Bind acceptance to current Calendar coverage. |
| [PR #651 — Finance commitments and protection floor](https://github.com/coopersully/personal-os/pull/651) | Qualified commitments and floor estimates | Coordinate migration 0239 after shared Finance chat 0238. Check the actual journal before allocating another number. Verify person attribution and expected revisions before using facts. Test position and payday against the same bank evidence. |

### Where a green test could mislead us

- **Tasks and Calendar.** The existing close-out test accepts an elapsed event. Schedule
  acceptance can update a task timestamp without proving a private hold. C5, C6, C9 and
  P2 need negative evidence and member-specific read tests.
- **Habits and goals.** Finance has separate Goal references. Chart edits can create new
  response IDs. D1, D2 and D4 verify identity, corrections and access on old reviews.
- **Mail and Today.** Initial provider pages can omit older records. Reply pickup can
  change the parent message. A swipe can send immediately. M1, M5, M10 and P9 must
  exercise real entry points, dispatch and a late urgent item.
- **Intelligence and Finance.** Owner filtering alone cannot enforce a restricted role.
  A 50-group diagnostic cap and 400-day scoring cleanup can hide history. I1 and I6–I8
  compare independent source inventories, archived evidence and disclosure receipts.
- **Clients and recovery.** Exporting Expo does not identify the shell that actually opens.
  A database rollback rehearsal does not exercise application authorization. F5–F8 need
  the signed artifact, restricted invitation and isolated application restore.
