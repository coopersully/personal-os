# nohmi master plan

**First, make each workspace worth using on its own. Then reduce the work of keeping it organized.** The [product priorities](../../product/master-design.md#product-priorities) apply across all six epics. The epic numbers group related work. They do not put Mail or Finances behind the other workspaces.

This is a **proposed delivery sequence** against the [master design](../../product/master-design.md) and [full requirements](../../product/master-plan.md). It assumes the [December 17 integration set](sources/README.md) lands with the replacement versions winning. That is a planning assumption, including for drafts. It changes no approval, pause, merge or release decision. None of the checkboxes below claim production acceptance.

## Start here

Follow the [approved December 18 defaults](../../product/master-plan.md#accepted-product-decisions--december-18)
for implementation and [operations](../../knowledge/operations.md) for readiness.
Outlook and Microsoft Entra registration are deferred. The [first complete release](../../product/master-plan.md#first-complete-release)
requires direct and assisted journeys, full audit coverage and verified iPhone, Mac and web builds.

Read the [December 18 reconciliation](reconciliation.md) for the five workstreams, conflicts,
remaining assumptions and changes since the snapshot. Follow the [glossary](../../product/glossary.md)
for product terms. Use the [knowledge base](../../knowledge/README.md) for dated decisions and open questions.

The [December 18 workspace comparison](standalone.md) reconciles newer main and open work, then maps 19 products to the [standalone acceptance tests](../../product/master-plan.md#standalone-workspace-tests). Use it alongside the original source register.

1. **Prove the workspace.** Run the [everyday jobs](../../product/workspaces.md#what-makes-a-workspace-worth-switching-to) without an agent. Start with multi-account Mail in M1, Tasks capture and organization in C1–C2, Calendar editing and invitations in P2–P3, and the account-to-budget journey in F1–F3. Record where people need another app, redo work or cannot correct a result.
2. **Prove the benefit of upkeep.** Repeat each job on the same data with authorized automation. Compare time, app switches, decisions and corrections. The [decision inbox](../../product/workspace-stewardship.md#what-belongs-in-the-decision-inbox) should remove routine steps while surfacing every unresolved choice. A lower count caused by missing data or hidden work fails the test.

### Required for every workspace

[Auditability and access to your data](../../product/master-plan.md#auditability-and-access-to-your-data) apply from the first increment. Start [I6 action history](05-personal-intelligence.md#i6--trace-every-action) and [I7 source access and export](05-personal-intelligence.md#i7--inspect-and-export-all-data) alongside I1. Each domain owns its record coverage. Run [I8 periodic audits](05-personal-intelligence.md#i8--run-a-periodic-audit) against the same snapshots. C6, D4, P2, M1 and F9 carry the domain tests. F7 covers recovery.

### Upkeep delivery

Use the [workspace operating rules](../../product/workspace-stewardship.md#upkeep-by-workspace) to decide what happens on each pass. The [19-product comparison](standalone.md) identifies the direct work each automation should save. The [merged automation notes](../../knowledge/agents-and-automations.md) describe one recommended automation per workspace and a separate coordinator. Test the [effective workspace policy](../../product/workspace-stewardship.md#effective-autonomy) against existing grants.

1. **Establish controls.** [I9](05-personal-intelligence.md#i9--upkeep-controls-and-run-history) uses I1, I3, I5 and I6. Build the [M3 inbox](04-communication.md#m3--one-decision-inbox) against the same decision and receipt IDs. Keep M2 notification settings independent.
2. **Exercise each owner.** Run [Mail M8](04-communication.md#m8--mail-upkeep), [Tasks C9](01-commitments.md#c9--tasks-upkeep) with [habits and goals D6](02-personal-development.md#d6--habit-and-goal-upkeep), [Calendar P8](03-intelligent-planning.md#p8--calendar-upkeep) and [Finances F12](06-product-completion.md#f12--finances-upkeep) independently before combining their results.
3. **Combine outcomes.** P4 assembles the Sunday plan with the coordinator. P5 displays F12 choices through M3. Test both against the same inbox, then repeat with one source unavailable and one prior decision corrected.

### Today and decision inbox delivery

Start with the [worked morning and decision card](../../design/pages/decision-inbox.md). Keep
[Today’s existing briefing](../today/README.md), the [shared decision stack](../pr-613-decision-stack.md)
and [supported Undo operations](../pr-undo-decision-stack.md). The following work connects them.

1. **Collect the choices.** [M9 grouping and navigation](04-communication.md#m9--group-the-inbox-and-preserve-the-route) extends M3 with shared decision identities, reviewed batches and exact routes. C9, D6, P8, M8 and F12 supply live eligible records.
2. **One order.** [P9 priority](03-intelligent-planning.md#p9--prioritize-the-full-day) merges those choices with direct needs before the five-row limit. I9 constrains the coordinator. M2 independently applies notification rules.
3. **Two ways to act.** [P10 briefing](03-intelligent-planning.md#p10--make-today-readable-at-a-glance) opens the right record or [M10 decision card](04-communication.md#m10--answer-one-question-and-leave). F6 checks cross-device behavior. F8 tests comprehension and recovery.

### Where the new work fits

| Start from | Build the direct path | Then extend it |
| --- | --- | --- |
| M1 account capabilities | [M5 compose](04-communication.md#m5--finish-a-reply) → [M6 delivery](04-communication.md#m6--control-delivery) | [M7 search and replies](04-communication.md#m7--find-and-finish-a-batch) can start with search while delivery is in progress. |
| C1 capture and C2 editing | [C7 day planning](01-commitments.md#c7--capture-and-plan-a-day) | [C8 project reuse](01-commitments.md#c8--reuse-a-project) feeds P4 through C9. [D5 sessions](02-personal-development.md#d5--measure-a-session) need C4 and D2. |
| P1 availability and P2 editing | [P6 entry and zones](03-intelligent-planning.md#p6--enter-once-and-compare-zones) | [P7 invitations and attendance](03-intelligent-planning.md#p7--negotiate-and-attend) extends P3. |
| F1 position and F3 close | [F9 statement review](06-product-completion.md#f9--verify-and-correct-a-charge) and [F10 cash flow](06-product-completion.md#f10--see-when-money-runs-short) | [F11 recurring charges and disputes](06-product-completion.md#f11--follow-a-charge-to-resolution) uses F9 credits and F10 projections. |

### Example across workspaces

A booking arrives in Mail. Calendar recognizes the agreed time once, keeps its evidence and catches a conflict with a task. Tasks offers to move the work. The person sees one reason and one proposed time on Today, accepts it, then changes their mind. Undo restores only the unchanged reservation. If a provider disconnects halfway through, the booking survives, the move stays unresolved and the person sees one repair. The next review explains what actually happened.

| Epic and proposed integration lead | First useful increment | What proves the whole epic |
| --- | --- | --- |
| [1. Commitments](01-commitments.md) · Tasks | Import a changed list without overwriting a local edit | A repeated or shared commitment survives edits, reminders, scheduling, completion and Undo across devices. |
| [2. Personal development](02-personal-development.md) · Tasks | Show why one task matters | A goal and habit inform a review without treating missing observations as failures. |
| [3. Intelligent planning](03-intelligent-planning.md) · Calendar with Today | Explain whether today's work fits | A new conflict produces a feasible, reversible plan without moving a hard commitment. |
| [4. Communication](04-communication.md) · Mail with Messaging | Find, answer and file a conversation across accounts | A mixed request survives partial success, retries and ambiguous replies without duplicate actions. |
| [5. Personal intelligence](05-personal-intelligence.md) · Knowledge and agent platform | Explain and correct one recommendation | A correction follows the person across hosts while a revoked source immediately stops contributing. |
| [6. Product completion](06-product-completion.md) · Finances with release integration | Trace a charge through a budget and forecast | Finance evidence, supported clients, recovery and research pass together on identified builds. |

### Decisions that change the backlog

The [December 13–14 refinements](sources/product.md#goals-and-habits) take precedence over the earlier ritual and tracking drafts. Tasks has four views — Today, Lists and Projects, Habits, and Goals. A reminder becomes a time on a task. A money goal is the same Goal seen in Finances. Morning and evening charts are edited in Tasks and shown in Today. The coordinator owns Sunday planning. Finances owns payday. Both automations post decisions to Today. Preserve older proposals and history when changing their presentation.

### Sequence and handoffs

Use eight domain chats to deliver the six epics. Each section has one accountable owner.
The two starting tasks per row can run concurrently. Give each a separate implementation
worktree, a failing example on current main and a test of the agreed response from its
neighbor. Record the revision, result and unresolved dependencies in the existing epic.
Read-only planning chats do not own writable checkouts or carry approval to ship.

| Domain chat | Sections owned | First task | Second task |
| --- | --- | --- | --- |
| Tasks and commitments | C1 C2 C3 C4 C5 C6 C7 C8 C9 | Persist import and occurrence identity in task import. Replay an interrupted copy. | Protect private slots in task reads and serialization. Test a third member’s filtered query. |
| Habits and goals | D1 D2 D3 D4 D5 D6 | Map existing Finance allocations to stable Goals. Dry-run same-name cases twice. | Build observation revisions and scoped history. Correct a confirmed chart entry offline. |
| Calendar and planning | P1 P2 P3 P4 P6 P7 P8 | Compute busy intervals separately from display calendars. Test hidden mirrors. | Own schedule proposal routes and local hold acceptance. Cancel a conflict before commit. |
| Mail and messaging | M1 M4 M5 M6 M7 M8 | Resume historical connector sync and expose per-account capabilities. Find an older invoice. | Classify inbound texts once before routing or recovery. Replay ambiguous replies. |
| Today and decisions | P5 P9 P10 M2 M3 M9 M10 | Define versioned choices and deferrals. Reject a phone replay after Mac Undo. | Build Today collection and ordering against simulated choices. Put the urgent item last. |
| Intelligence and audit | I1 I2 I3 I4 I5 I6 I7 I8 I9 F4 | Implement scoped source reads and durable disclosure receipts. Revoke during traversal. | Preserve historical balance evidence in forecast maintenance. Resume a fixed-cutoff export. |
| Finance and reconciliation | F1 F2 F3 F9 F10 F11 F12 | Unify position and intraday forecasts. Test a debit already reflected by the bank. | Version posted closes and rollover. Change priorities after a close. |
| Clients and release | F5 F6 F7 F8 | Bind workspace entitlements to invite redemption in auth. Replay an old session. | Identify both renderer and shell in signed builds. Exercise old-tab rollback. |

**Integrate in this order within each dependency chain.** Publish small typed examples for
success, stale data, revoked access and unknown outcomes first. Run the same tests against
the real adapter before enabling a path. A missing producer blocks that integration alone.

1. **Access and evidence.** F8 supplies account entitlements and revision. I1 intersects
   these with actor, operation and source grants. I6 records attempts before effects or
   disclosure and supplies the snapshot cutoff. I7 builds manifests from domain adapters
   against that cutoff. I8 reconciles independent counts. I9 checks policy and run history.
   Apply these checks to each increment, including direct use without an agent.
2. **One decision path.** M3 defines owner, account, work and choice IDs, revision,
   kind, outcome, evidence, deadline, dependencies, allowed route and coverage. Producers
   own mutations. M9 filters and groups authorized projections. P9 alone selects and ranks
   the complete day, then P10 renders five summaries. I9 can validate tie ordering only.
   M2 independently evaluates interruption intents. M4 uses M3 bindings and I4 receipts.
3. **One schedule.** P1 returns windows, zone, conflicts, coverage and revision without
   waiting for Tasks or Habits. D3 supplies optional preferences and consumes those windows.
   C5 owns private task reservations. P2 alone commits Calendar holds and separately
   authorized provider writes. C6 supplies assignment and proof, C8 dependency readiness,
   C9 one revisioned eligible list. P4 combines it with P1 and P8 for the coordinator.
4. **One payday.** F1 records confirmed or reversed pay. F12 alone writes a versioned
   decision set per eligible receipt, possibly empty. P5 reads it through M3 and projects
   the D3 charts separately. No second trigger, approval or notification on refresh.

**First joint demo.** Use a synthetic account and the flight receipt below. Start with a
direct booking and task edit, then enable the authorized adapters one at a time. Connect
Mail evidence (M1, M8) to a private booking (P2), then repair the clash with an existing
C5 reservation through P8 and P4. Follow that choice through M3, M9 and P9.
In parallel, connect the posted charge through F1
and F12, and a chart correction through D2 and D3. Compare Activity and export to the
fixture after Undo. Repeat with a Tasks-only invite. The person must still be able to
plan a day without seeing a flight, charge or restricted count. Keep provider writes
simulated for this demo. Live acceptance remains a separate release check.

**Implementation kickoff · December 18.** All eight domains have begun work in isolated
checkouts. Keep boxes open until the receiving branch has evidence. For the first shared
migration changes, reconcile the incoming Finance facts migration with main first, then
integrate F8 invitation entitlements, then F3 close revisions. Use fixtures while waiting
for the previous schema. If the incoming change is withdrawn, reassess numbering from main.
Clients owns the corresponding authentication wiring. I1 consumes its workspace grants.

**Keep shared edits serial.** The domain owns its adapter and tests. Assign one integrator
at a time for schema, migration journal and snapshots, route registration, OpenAPI, MCP
index and generated tool docs, and each native target. Rebase before allocating migrations.
Calendar owns schedule proposal routes, Tasks owns task eligibility, Today owns shared
decision types and deferrals. Share fixtures across those boundaries. If a draft drops
out, reopen its missing behavior with the receiving owner before claiming parity.

**Release by evidence.** Follow the [workstream sequence](../../knowledge/master-plan.md#sequence-from-here)
for promotion. Prove each direct journey, then replay with upkeep, denied access and a
provider timeout. Run F5–F8 on identified candidates. Rerun affected evidence after a
contract, migration or build change. Keep a failed capability off and verify rollback.

### Implementation entry points

Begin at the owner that enforces the behavior. The letters link the plan to the relevant code on the planning base. Check for moves when integrating the PRs.

| Sections | Existing owner | First integration check |
| --- | --- | --- |
| C1–C9 | [Task service](../../../apps/api/src/tasks/service.ts) and [schedule proposals](../../../apps/api/src/routes/schedule-proposals.ts) | Reuse ownership and revision checks for import, completion, grants and reservations. |
| D1–D6 | [Goals](../../../apps/api/src/routes/goals.ts), [weekly review](../../../apps/api/src/routes/weekly-review.ts) | Preserve existing goal identity and permission-filtered snapshots while introducing observations. |
| P1–P10 | [Today glance](../../../apps/api/src/routes/today-glance.ts), [Calendar](../../../apps/api/src/calendar/service.ts), [rituals](../../../apps/api/src/today/ritual-service.ts) | Reuse the briefing across clients and keep provider effects inside Calendar. |
| M1–M10 | [Mail service](../../../apps/api/src/mail/service.ts), [notification policy](../../../packages/domain/src/notification-policy.ts), [texting](../../../apps/api/src/routes/texting.ts) | Keep one work identity across a domain decision, notification and reply. |
| I1–I9 | [Knowledge search](../../../apps/api/src/knowledge/search-service.ts), [host service](../../../apps/api/src/agents/automation-host-service.ts) | Verify both a stale grant and a stale knowledge revision at the consuming operation. |
| F1–F12 | [Finance position](../../../apps/api/src/finance/position.ts), [client route inventory](../../engineering/expo-route-inventory.md), [deployment](../../deployment.md) | Compare the same account and signed-in journey across deployed artifacts. |

## Reconcile the original plan

| Original epic | Remaining work and evidence owner |
| --- | --- |
| 0 · Contracts, migration and design system | F5 inventory and F6 platform consistency |
| 1 · Identity, access, privacy and audit | I1–I2, I6–I8, F7 recovery |
| 2 · Connectors and reconciliation | F2 common recovery, C1 imports, P2–P3 Calendar, M1 Mail |
| 3 · Commitment graph | C1–C9, D2–D3 for observations |
| 4 · Calendar | P1–P4, P6–P8 |
| 5 · Mail | M1, M5–M8, C6 and P4 for source handoffs |
| 6 · Agent policy and reviews | I1–I5, I8–I9, M2–M4, M9–M10 and F4 |
| 7 · Capacity and Today | P1, P4–P5, P9–P10, M9–M10, C4 focus |
| 8 · Knowledge, goals and habits | D1–D6 and I2 |
| 9 · Finance | F1–F4, F9–F12, P5 payday |
| 10 · Devices and communication | C3, C7, M2–M4, M9–M10, P10, F5–F7 |
| 11 · Assisted workflows | [Workspace upkeep](#upkeep-delivery), P4–P5 planning, D4 reflection, F3 monthly close, M4 texting, I3–I5 hosts |
| 12 · Launch | F5–F8 and every epic's acceptance journey |

### Knowledge and decisions

| Question | Read first | Reconciliation |
| --- | --- | --- |
| What belongs where? | [Workspaces](../../product/workspaces.md), [stewardship](../../product/workspace-stewardship.md), [system shape](../../architecture/0001-system-shape.md) | Mail owns correspondence, Tasks owns intent, Calendar owns time, Finances owns money. Today projects records. Agents run outside nohmi. |
| Which experience wins? | [Principles](../../design/principles.md), [interaction research](patterns.md), [Today](../../design/pages/today.md), [rituals](../../design/redesigns/rituals/spec.md) | Use the December briefing, optional ritual cards and one decision at a time. Retire the competing dashboard and full-screen ritual proposals. |
| What is personal? | [Knowledge](../../product/user-knowledge.md), [Tasks charter](../../product/tasks-workspace-charter.md), [incoming decisions](sources/product.md) | Keep observations and commitments distinct inside Tasks. Remembering a preference creates neither a habit nor authority. |
| Who may act? | [Agents](../../specs/workspace-agents.md), [hosts](../../product/automation-hosts.md), [settings](../../product/workspace-settings.md), [texting](../../product/texting-operations.md) | Coordinator delegates. Each workspace enforces its own policy. A client, channel or schedule cannot expand a grant. |
| What can we claim? | [Implementation log](../../product/implementation-log.md), [release guide](../../releasing.md), [delivery evidence](../../engineering/acceptance-contract.md) | Reconcile old branch labels with GitHub, code and deployed builds. Use [tracking policy](../../engineering/work-context.md) for execution. |

**Outside the current target.** Keep Windows, native Android and dedicated iPad delivery deferred under the [platform decision](../../engineering/expo-web-migration.md). Keep continuous two-way task sync, clinical interpretation, money movement and built-in agents out of this sequence. Apply I1 source controls and private-by-default sensitive observations from the first release. The Finance audit's proposed autonomy thresholds do not grant authority.

## How to close a slice

Use the stable heading as the task identity. Tick a box only with a linked change and reproducible result. Reuse existing proof where the integration set covers a requirement. If a PR drops scope, reopen the corresponding assumption in the receiving epic. Keep a failed check open with its owner, next observation and recovery path.

- **Before building** record the actual owner, prerequisites and current contract under the heading. Mark proposed choices as such until the owning spec settles them. Apply [AC-01–08](../../engineering/acceptance-contract.md) and [code standards](../../engineering/code-standards.md) by affected surface.
- **Before merge** attach domain happy path and denial tests, connector replay or simulator evidence where relevant, keyboard and screen-reader journeys, preview, audit, revoke and recovery checks, independent review and [candidate verification](../../engineering/delivery-verification.md). Record migration order, rollback and who will observe the release.
- **Before closure** attach the released build, provider/device evidence, production observation and user research where required. Record what remained disabled. Keep the operational checklist in the owning PR. Update canonical docs for durable changes.

### Integrated acceptance

- [ ] **Today and Reviews leads** replay the seven-need morning, putting the most urgent item on the final source page. Confirm it leads the briefing, the sixth item remains reachable, a cross-device change invalidates the active card safely and all counts reconcile through Undo. Repeat without an agent and with stale coverage.
- [ ] **Coordinator** replay the [flight receipt](../../product/workspace-stewardship.md#one-inbox-across-four-workspaces). Enable private booking additions, an applicable filing rule and matching under Finance policy. Supply one unique posted charge and a conflicting reservation outside automatic move authority. Expect one private event, one verified match, one filed message and one scheduling choice. Repeat with grants alone, revoked authority before dispatch and duplicate input. Require zero unauthorized effects and no duplicates. A later amount mismatch belongs only to Finances. Repeat after hand correction and verify no repeated decision or notification.
- [ ] **Planning lead** replays the booking journey above with a duplicate message, stale calendar and concurrent task edit. Verify one linked event and no silent overwrite.
- [ ] **Knowledge lead** repeats a weekly review after excluding a workspace and revoking a host. No private fact leaks through a count, explanation, widget, notification or retry.
- [ ] **Messaging lead** interrupts a multi-workspace request after one success, restores service and resumes only unresolved work. One receipt per effect and one coherent reply.
- [ ] **Release lead** verifies 100% action attribution against independent evidence and complete exports against each workspace inventory. Run each audit with seeded mistakes and missing evidence. Block acceptance for an unexplained omission, unauthorized disclosure or incorrect all-clear.
- [ ] **Release lead** reconciles every row above to evidence, including the non-agent path, and documents any optional deferral and its user-visible limitation. A missing required journey or safety check blocks completion. Run F8 before any claim of master product completion.

#### Workspace integration sources

The initial integration `73b9fa966` includes main `063943ffd` with workspace entitlements.
These are the original heads, grouped by the source that brought them into this candidate.
Git ancestry covers 21 heads. The last two Finance rows use the file comparisons below.

| Workspace | Original change | Original head | Integrated through |
| --- | --- | --- | --- |
| Tasks | [PR #661 — Task access and completion](https://github.com/coopersully/personal-os/pull/661) | `b778d0059` | `348a7f336` |
| Tasks | [PR #659 — Weekly eligibility](https://github.com/coopersully/personal-os/pull/659) | `b1b035f0c` | `348a7f336` |
| Tasks | [PR #676 — Prerequisite evaluation](https://github.com/coopersully/personal-os/pull/676) | `4b1efb322` | `348a7f336` |
| Tasks | [PR #677 — Evidence of completion](https://github.com/coopersully/personal-os/pull/677) | `9e20c045b` | `348a7f336` |
| Tasks | [PR #680 — Recheck invitations](https://github.com/coopersully/personal-os/pull/680) | `d9c301747` | `348a7f336` |
| Tasks | [PR #688 — Batch recovery privacy](https://github.com/coopersully/personal-os/pull/688) | `26a1f4722` | `348a7f336` |
| Tasks | [PR #662 — Reminders import](https://github.com/coopersully/personal-os/pull/662) | `d3c5722c6` | `af43535bb` |
| Tasks | [PR #678 — Work days and deadlines](https://github.com/coopersully/personal-os/pull/678) | `ad717c59b` | `af43535bb` |
| Tasks | [PR #689 — Alert reconciliation](https://github.com/coopersully/personal-os/pull/689) | `18c90c8f8` | `af43535bb` |
| Tasks | [PR #690 — Focus intervals](https://github.com/coopersully/personal-os/pull/690) | `587c8fe46` | `af43535bb` |
| Calendar | [PR #654 — Calendar Next privacy](https://github.com/coopersully/personal-os/pull/654) | `bcdbdf0b5` | `0bf022866` |
| Calendar | [PR #655 — Calendar clock changes](https://github.com/coopersully/personal-os/pull/655) | `d6ee301c1` | `0bf022866` |
| Calendar | [PR #684 — Private Mail additions](https://github.com/coopersully/personal-os/pull/684) | `a647e2136` | `0bf022866` |
| Today | [PR #664 — Confirm mobile replies](https://github.com/coopersully/personal-os/pull/664) | `7a93136a2` | `0b8a3fea9` |
| Today | [PR #665 — Reopened schedule choices](https://github.com/coopersully/personal-os/pull/665) | `c6cfb1325` | `0b8a3fea9` |
| Today | [PR #675 — Prioritize Today](https://github.com/coopersully/personal-os/pull/675) | `59caa051e` | `0b8a3fea9` |
| Today | [PR #683 — Retired ritual links](https://github.com/coopersully/personal-os/pull/683) | `e0a3265f2` | `0b8a3fea9` |
| Mail | [PR #667 — Historical sync](https://github.com/coopersully/personal-os/pull/667) | `1925eaedf` | `165b24f3e` |
| Mail | [PR #668 — Verified evidence and delivery](https://github.com/coopersully/personal-os/pull/668) | `933a8dfdf` | `165b24f3e` |
| Mail | [PR #672 — Confirmed pickup](https://github.com/coopersully/personal-os/pull/672) | `2340ad9d7` | `165b24f3e` |
| Finance | [PR #686 — Stable recurring bills](https://github.com/coopersully/personal-os/pull/686) | `7647d3746` | `42bbf9b6d` |
| Finance | [PR #653 — Finance channel archive parity](https://github.com/coopersully/personal-os/pull/653) | `94eff44f3` | `fd5f334c3` |
| Finance | [PR #679 — Finance responder attribution](https://github.com/coopersully/personal-os/pull/679) | `23c87c7aa` | `fd5f334c3` |

**Finance provenance.** Nine files match `fd5f334c3` exactly. The tenth, the [F4 record](06-product-completion.md),
also includes the F8 evidence from main.
Six files match the original heads byte for byte, including the archive parity query
and test, the retirement checklist, the outbox test and both responder modules.
The conversation suite keeps attribution tests and adds the exact PostgreSQL timestamp
and tie checks from `d6092c8af`. Cutover and instruction history match that same pin. The owner verified 120 tests across
six suites. The recurring bill repair in `8a1120a05` preserves identity across backfill.
Finance verified 30 PostgreSQL cases for `ab96983ac`, including the
[currency checks](../../../apps/api/src/finance/recurring-catchup-currency.integration.test.ts)
that require a consistent original currency before advancing a series across multiple postings.
On `b8c1f1234`, a same-name merchant with another ID or a charge one cent outside
the bill’s tolerance could supply unrelated currency evidence. All 34 selected PostgreSQL
checks passed after requiring matching merchant identity and amount within tolerance.
Both mismatches preserve the bill and its open alert on replay. A matching USD posting still advances it.

**Shared contracts.** Calendar keyboard edits from `7c3c4d994` accompany the Calendar
privacy work. Today’s `b2c63d4aa` revision fields and Mail’s private search both survive
in the API client. `ca8be5b65` keeps the invalid route cases and the versioned-write
test from `8b4cbe2e1`. The [operation inventory](../../../integration/workspace-agent/operation-cases.test.ts)
failed on two missing Calendar boundaries. All 17 cases passed after `9983c7dbf`
kept selection and editor time checks owner-only. No MCP tools were added.

**Decision privacy.** `9ff4a1e27` and `73b9fa966` gate [shared Task choices](01-commitments.md#c5--reservation-contract).
The 14 schedule route tests and two related suites passed. An uppercase UUID and its
lowercase retry share one record, including Later and answer. Mismatched pointers stay
unavailable. Shared Project scheduling stays off until Tasks checks the assignee at
presentation and settlement. Import, occurrence and focus fixtures do not establish device delivery.

**Personal schedule revisions.** [Today’s replay evidence](04-communication.md#m3--one-decision-inbox)
in `e7b4959f7` documents the two stale writes on `5d9a1147b`. The paired owner change
`8af1c8f12` carries `16543a56c` and the authenticated session test, retaining the
five-item preview for agents without coordinator access. After Undo, an old answer
returns 409. After another acceptance, the old Undo returns 409. Both leave the
Task’s time and revision unchanged. The weekly preview has no registered production caller.

In `6a05646b5`, Calendar rechecks a decline after waiting for the proposal lock.
Legacy questions keep their original channel post, including mixed-case UUIDs.
A legacy move without evidence stays out of the queue. A later source edit permits
a fresh proposal. If an accepted slot expires before Undo, the client can confirm
the exact inverse after a lost response without offering the expired slot again.
Expo `2633289a7` preserves the last card’s Undo for the answering account through
an empty refresh or lost agent connection. The initial 18 suites passed 375 tests.
All 167 tests in the nine affected suites passed after these repairs. TypeScript
diagnostics were clean on all 39 changed files. Biome reported no errors.

**Schedule retries and access changes.** The original duplicate acceptance returned
409 on `5c38cb736`. In `5aa7f7458`, a repeated answer returns its immediate matching
receipt without a second write. Reopened, opposite and older answers still fail.
All seven [authenticated races](../../../apps/api/src/routes/schedule-authority.integration.test.ts)
failed before `439225cb6` and passed afterward. Settlement and Undo verify the same
session and account grant revision after the proposal wait, including an intervening
downgrade and restore. A revoked request cannot mark the choice stale or read a
duplicate receipt. Calendar `680ffd795` and `5c173b655` recheck occupancy after
that access check for both current and legacy proposals. Shared scheduling stays off.

Mobile `d974c06f6` keeps Finance replies and retries in their original sign-in.
[Switch tests](04-communication.md#m3--one-decision-inbox) are documented in `bb79cfa92`.
The 14 combined suites passed 332 cases on `5c5d8d4e5`. Two additional tests in
`3412dd43e` reproduced missing Finance feedback when opening the conversation
while a receipt was pending. The fix in `7cf3b6cfa` also changed dismissal for
closed queues. `20a827c8c` limits the new behavior to typed Finance replies.
All five mobile suites passed 194 cases on `e296e1039` using test doubles. The
12 changed TypeScript files had zero diagnostics and no Biome errors. The two
existing warnings concern non-null assertions in the Finance card tests.

**Today queue access.** On `184ee6805`, an agent without a live coordinator grant
received two decisions beyond the five visible needs. The [queue guard](../../../apps/api/src/today/glance-service.ts)
and coverage field from `16543a56c` limit that agent’s count to five and mark the review
incomplete. The [seven-item regression](../../../apps/api/src/today/glance-service.test.ts)
keeps all seven in the count for the person and a live coordinator. The service and
domain suites passed 62 tests, and 12 wiring and integration checks passed, including
coordinator revocation. Shared scheduling remains off.

**Focused verification.** Shared client, domain, Mail search and Calendar grid checks
passed 125 cases. After the entitlements merge, the shared client, serialization and
Texting suites passed 44 cases. `09cca7e5b` waits for the unique Sonner error to become
visible without changing the timeout. Four failed refresh probes reproduced unsupported
Calendar success copy before `72ebc0345`. The three grid suites then passed 69 cases.

**Mail service setup.** Hosted job `156032687058` received HTTP 502 from Docker Hub
before PostgreSQL started. On `5301527fe`, all 26 cases in the unchanged
[Mail service suite](../../../apps/api/src/mail/service.integration.test.ts) passed
locally with `--maxWorkers=1` and cached `postgres:17.5-alpine`. Hosted image retrieval
remains unverified.

**Native inputs.** The original eight native blobs match `1abf119a3`, including iPhone
freshness and planning midnight. Swift 6.4 parsed all seven Swift files. Xcode
`swift-format lint --strict` passed the four iPhone files. The three Mac files retain
the same 11 diagnostics on identical lines as `063943ffd`. Rustfmt 1.9.0 passed
`--edition 2021 --check` on `coordinator.rs`. The SHA-256 of the ordered
`git ls-tree` entries for those eight paths is
`ac2d273d068dbc2a5fc6ebaa0a3a42e03a9ad6f6bfde18481af0687f0033628d`.
Swift 6.4 parsed all four additional Today files. They match `76c83718f` byte for
byte, preserving the [Mac tests and widget type check](04-communication.md#m3--one-decision-inbox).
Installed-device replay remains open.

**Mail recovery.** `1154967bd` includes scoped Calendar access and the IMAP reader fix.
The [source-only check](../../engineering/connector-reliability.md) matched all ten
reader and service blobs. Three offline checkpoint cases and three selected PostgreSQL
cases passed on `dca0f8daf`. Image identity, provider behavior and attended recovery
remain unverified. These focused results leave the integrated acceptance gates open.
