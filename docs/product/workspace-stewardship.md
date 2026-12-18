# nohmi workspace stewardship

- Status: Target product doctrine
- Last reconciled: 2026-09-10

## Product definition

The [first product priority](master-design.md#product-priorities) is a workspace people can use fully
by hand. Upkeep should remove repeated work from that experience. Compare the same job with
upkeep off and on. Success means less sorting, fewer interruptions and simpler choices while the
person can still find and correct every result.

### What belongs in the decision inbox

- Handle authorized, well-understood work quietly. Keep receipts in Activity and make reversible
  changes easy to undo. Routine successes and automatic retries need no answer.
- When judgment is needed, gather the relevant evidence first. Ask one specific question with a
  recommended answer and its consequence. Prefer yes or no. If the evidence cannot support a
  recommendation, ask for the missing fact or show the specific repair.
- Show a decision once across workspaces. Today, workspace Reviews and authorized channels refer
  to the same underlying question. Resolving it anywhere clears it everywhere. Deferring it preserves
  the question. A repeat scan alone cannot justify asking again.
- Apply the answer to the exact record under current permissions. A one-time answer never becomes
  an ongoing rule without the required preview and approval.

### Periodic audits

The person can run an audit now or choose a recurring review with an authorized agent. Start
with all retained history or a selected period, source or rule. Offer a comparison with the last
run and a full recheck. Keep the report accessible even when nothing needs a decision.

1. **Did we miss anything?** Compare independent source inventories, statement totals or sync
   checkpoints with stored records and action history. Identify gaps, duplicate imports, skipped
   pages, stale feeds and unresolved effects. If the source cannot establish completeness,
   explain what remains unknown and offer a repair.
2. **Did we handle it correctly?** Review the original evidence against classifications, rules,
   exceptions and prior human decisions. Inspect work marked handled as well as open queues.
   Distinguish verified errors, possible mistakes and deliberate exceptions.
3. **What should change now?** Show the pattern, the affected records and counterexamples.
   Replay a proposed change against earlier periods, including a period outside the examples
   that suggested it. Show what would improve, regress or remain uncertain.
4. **Did the fix work?** Keep correcting history separate from changing future behavior. Apply
   only the approved scope under current policy, record each outcome and rerun the check. A
   dismissal stays quiet until the evidence changes. Keep one actionable decision in the inbox
   and the full findings, coverage and comparison in the [audit report](../issues/master-plan/05-personal-intelligence.md#i8--run-a-periodic-audit).

### Workspace responsibility

A workspace steward is nohmi's persistent expert behavior for one product workspace. It maintains
that workspace's living ledger, applies approved domain knowledge and rules, completes authorized
work, isolates questions that require human judgment, learns from answers and safe reinforced
patterns, and produces an evidence-backed review of the current state and how to improve it.

The person may describe how they want the workspace to operate in ordinary language. Guided setup
turns that intent into explicit source meanings, preferences, review cadence, notifications, and
proposed rules. It may propose a complete rule set at once, but every rule remains inactive until a
dedicated, version-bound preview shows its scope, examples, consequences, conflicts, authority, and
recovery path and the owning domain receives the required approval.

The steward is not an MCP prompt, scheduled client automation, batch-cleanup endpoint, or separate
agent persona. It is nohmi product behavior owned by the domain and available consistently to the
app, API, MCP clients, desktop client, and future first-party callers. A client should be able to
express a small intent such as `maintain finances`; the Finance domain, rather than the client,
knows what maintaining Finances entails.

The four core stewards are Mail, Tasks, Calendar, and Finances. Their complete purposes and
interfaces are defined in [`workspaces and interfaces`](workspaces.md).

Each steward's sources, maintained-state definition, maintenance guidance, notification overrides,
rules, learning, recovery, data controls, and domain access posture have one canonical editor inside
that workspace. Centralized Settings owns global policy, channels, connected-agent credentials and
scopes, and User Knowledge controls; its cross-workspace overview summarizes and deep-links to
workspace controls without duplicating their editors. The accepted October 1
[Settings architecture](../design/pages/settings-architecture.md) supersedes this document’s
earlier Settings-owned Reviews placement. Current operational Reviews use the
[workspace flow](../design/pages/reviews.md), with domain-owned decisions and actions.
Texting’s accepted unified cross-workspace review destination remains an implementation gap;
the scoped UI does not satisfy it, and the old Settings URL currently falls back to Account.

## What every workspace steward owns

Each workspace defines these domain-specific capabilities:

1. **Living ledger.** Canonical records, source evidence, provenance, freshness, reconciliations,
   annotations, decisions, rules, questions, and prior review artifacts.
2. **Expert playbook.** A researched, versioned model of the professional disciplines needed to
   care for the ledger. The steward combines their useful methods without claiming a human
   credential.
3. **Definition of maintained.** Observable conditions that distinguish healthy, stale, uncertain,
   incomplete, and blocked states.
4. **Knowledge contract.** The required, optional, and prohibited User Knowledge for each workflow,
   including freshness, sensitivity, missing-data behavior, and allowed learning outputs.
5. **Guided setup.** A resumable interview that learns the person's goals, source meanings,
   constraints, desired workflow, and review preferences, then proposes configuration and any
   number of inactive rules for dedicated preview.
6. **Surgical operations.** Narrow reads, previews, annotations, corrections, and approved actions
   for one exact record or decision.
7. **Maintenance turn.** A durable, resumable workflow that brings all outstanding work—or a named
   time window or exact target—as close to maintained as current evidence and authority permit.
8. **Rulebook and authority.** Versioned domain rules, source meanings, thresholds, action policy,
   and explicit boundaries between automatic, proposed, approved, and unavailable behavior.
9. **Question and learning loop.** Bounded questions with the evidence and choices needed to answer
   them. Answers resolve the present case and may create or reinforce User Knowledge; reusable
   action rules remain subject to their domain approval policy.
10. **Analysis and advice.** A continuing interpretation of what the ledger means, what is changing,
   what the person appears to value, and what options would improve the position. Advice cites its
   evidence, assumptions, time horizon, confidence, and unresolved risks.
11. **Review artifact.** A durable period write-up that explains what was examined, changed,
    learned, left outstanding, and recommended next. It links back to source material, the User
    Knowledge revisions used, and the activity trail.

## The maintenance turn

A workspace maintenance turn follows one domain-owned loop:

1. Establish the requested scope, purpose, and evidence cutoff.
2. Synchronize or inspect every relevant source and report freshness honestly.
3. Load the bounded context pack required by the workspace's knowledge contract.
4. Reconcile duplicate, missing, conflicting, provisional, and stale material.
5. Apply the active rulebook and perform only actions allowed by current authority.
6. Use surgical operations to organize, annotate, classify, or repair exact records.
7. Queue irreducible uncertainty as compact questions; do not hide it in a generic failure count.
8. Recalculate the workspace's models, goals, health measures, and forward-looking risks.
9. Record proposed or reinforced knowledge separately from domain policy.
10. Produce advice and a review artifact, then verify the resulting state against the definition of
    maintained.

The result may be `maintained`, `maintained_with_questions`, `blocked`, or `failed`; it must never
claim completion merely because a process ran. Work that outlives a request uses API-owned durable
state, leases, idempotency, and recovery. Repeating the same intent must resume or verify prior work
rather than duplicate it.

A fact only the person can supply is a question, never a block or a failure. When Finance upkeep
lacks owner-only setup facts (the commitments to set money aside for and the cash protection
floor), preflight names them before any expensive work, keeps one open Finance question per
missing fact (reused, never duplicated, across scheduled runs and resolved once the fact exists),
skips only the position-dependent budget evaluation, verification comparison and period review,
and still synchronizes, reconciles, prepares, challenges and refreshes health. The run settles
`completed_with_questions` with recovery `needs_person_facts` and the missing fact ids; it does not
publish a period review from a partial position. Genuinely unavailable provider evidence still
blocks.

A `blocked` run is not a resting state. The scheduled maintenance tick re-checks parked Finance and
Mail runs that have been unchanged for 15 minutes, at most every five minutes per API process, and
each sweep continues after the last run it checked. Once their blockers clear, a Finance run resumes
in place when its saved evidence still applies and, for a host-bound run, its schedule and
connection grant are still live. Otherwise it closes as superseded and the next canonical start
opens a fresh run; its recovery names that next step (`restart_with_current_evidence`,
`restart_under_current_rulebook`, `reauthorize_host_schedule`, or `needs_person_facts` with the
missing fact ids for a run parked only on owner-only facts). A Mail run is superseded by a queued successor; a host-bound Mail run is left for
its host's exact-run retry. Each transition records a system audit event, and status reports the
run's new state rather than the old blocker.

For a request spanning workspaces, each child operation settles under its owning domain. The
coordinator preserves verified successes, keeps failed, blocked, and uncertain siblings explicit,
and reports the combined truth without claiming atomic completion or automatically undoing useful
work solely because another child failed.

## Durable work nodes

“Node” is the conceptual name for an evidence-linked unit that setup or maintenance leaves for the
person or a later run. The product should present concrete domain language—question, approval,
review, recovery step, follow-up, or completed-work summary—rather than expose a generic graph or
database term.

Every node has an owning workspace, type, lifecycle, source evidence, reason, consequence, related
records, and resolution history. Answering a node resolves the immediate case and may propose or
reinforce User Knowledge or a domain rule; it does not automatically turn the answer into authority.
Later runs must reuse resolved answers and active knowledge so repeated maintenance creates fewer
unnecessary nodes while still surfacing genuinely new uncertainty.

## Two operating modes

Every workspace supports the same conceptual pair:

- **Surgical:** inspect or change one explicitly identified item. This is the precise substrate used
  by the UI, an expert, or a maintenance turn.
- **Maintain:** do everything outstanding within `all`, a bounded time window, or an exact target.
  The domain decides the sequence and records each step.

MCP should normally expose a small orientation/status tool and one maintenance-intent tool for the
workspace, while retaining granular tools when callers need surgical control. Those tools are an
intent surface, not the place where expert judgment, context assembly, or workflow sequencing
lives.

Where onboarding is nontrivial, the same surface also exposes a setup intent or shared setup plan.
Across workspaces the vocabulary should remain predictable: setup defines how the workspace should
work, status explains its current state, maintain performs the durable stewardship turn, and
surgical tools inspect or change one exact thing.

Setup may return a large proposed rule set, grouped or paginated for usability, without activating
it. Each rule must remain individually inspectable and deselectable in a dedicated preview covering
condition, scope, source selection, representative matches and non-matches, action, consequences,
conflicts and precedence, required authority, and disable/rollback behavior. Activation binds to
the exact previewed versions; drift requires a new preview. Explicit workspace execution grants
and enabled review bypass permit an agent to activate eligible rules after that same inspection.
Bypass alone and ordinary write access do not authorize action-rule activation.

## Scheduling boundary

An external scheduler is the sole authority for invoking a maintenance intent at the person's
chosen cadence. Supported patterns include ChatGPT and Codex scheduled tasks, Claude recurring
tasks and routines, Gemini scheduled actions or headless automation, operating-system schedulers,
and other MCP hosts. nohmi never creates, edits, activates, pauses, or executes the recurring
maintenance schedule. The current compatibility matrix and official references live in
[`external automation hosts`](automation-hosts.md).

This authority is per schedule, not an exclusive workspace lease. The person may configure
multiple hosts and overlapping schedules for the same maintenance intent. Every declaration has an
immutable nohmi-owned local schedule identity. A declared schedule must pass that identity on each
invocation, where nohmi validates it against the authenticated connection and propagates it through
the run, health, revocation, idempotency, and coalescing records; a host automation identity remains
optional evidence. Manual and otherwise unscheduled invocations leave the schedule identity absent.
Compatible work coalesces or resumes, while incompatible scopes remain separate without replaying
completed effects.

The scheduler owns when to call. nohmi owns what the intent means, the knowledge and evidence it
requires, durable execution, policy, idempotency, questions, review, recovery, and the verified
terminal result. nohmi may show a declared expected cadence, last observed invocation, and overdue
or unknown check-in health, but these are observational and never trigger work. Scheduled prompts
must stay small and must not duplicate the domain workflow.

Internal queues, leases, retries, delayed authorized effects, and recovery timers may complete an
already accepted invocation. They cannot originate a new recurring maintenance turn.

A steward may publish a typed notification intent when maintenance completes, needs input, or
requires recovery. The shared Texting service—not the workspace—applies channel settings, renders
concise SMS, routes replies back to exact work nodes, and preserves delivery state. General inbound
texts are dispatched through the shared Texting coordinator; the workspace retains all domain
judgment and terminal truth.

## Learning and promotion

Agents save memory as they learn it, and it is active at once. An agent's inference stays
labeled inferred, and an agent change to a memory the person entered or confirmed becomes a
proposal for the person to resolve. There is no automatic promotion rule: agents judge each
memory's origin, freshness and conflicts before acting on it.

Memory never increases authority, activates an external action rule, or bypasses a domain's
approval flow. The complete lifecycle is defined in [`User Knowledge`](user-knowledge.md).

## Finance steward

The Finance steward combines the useful disciplines of a bookkeeper, accountant/controller,
financial planner, investment analyst, auditor, and financial coach. Its ledger includes accounts,
balances, transactions, classifications, transfers, income, recurring obligations, budgets,
savings, investments, liabilities, goals, questions, rules, and period reviews.

A Finance maintenance turn closes the selected period as far as the evidence allows: reconcile
accounts and transfers; classify and annotate posted activity; place spending and income against
the budget; update recurring, cash-flow, savings, investment, liability, and net-worth views;
separate one-off decisions from reusable rules; score financial health against an explainable
rubric; and publish a write-up of changes, budget position, outstanding questions, risks, and
recommended next steps.

Budget health includes pacing above and below the person's approved plan. The steward should warn
when spending threatens obligations or goals and also notice persistent underspending when it means
the person is not funding a stated need, goal, or quality-of-life priority; it informs the tradeoff
and lets the person decide what to value.

The current implementation realizes part of that turn as prepare → agent challenge → settle →
verify → period review. Preparation is read/project only. The agent reviews the entire candidate
against a fixed rubric and can correct, remove, or question work without mutating the canonical
ledger. Settlement applies that exact challenged candidate immediately when the user enabled
Finance review bypass, or places the whole turn into one app approval when they did not. Missing
facts remain questions in either mode.

Its advice should connect evidence to the person's goals and demonstrated tradeoffs. It may explain
budget reallocations, savings priorities, investment considerations, and relevant market context as
informational guidance. Volatile claims must identify their source and as-of time. The steward never
moves money, trades, pays a bill, files a return, invents missing facts, or presents itself as a
licensed fiduciary, accountant, or tax professional.

## Research and trust

Expert playbooks are product assets, not hidden model memory. Record their sources, jurisdiction or
market applicability, version, review date, assumptions, and which calculations or recommendations
they influence. Prefer primary and authoritative sources. Refresh time-sensitive material before
using it and make the evidence cutoff visible in the review.

Keep facts, inferences, preferences, policies, and recommendations distinct. Confidence cannot
replace evidence or authority. When sources conflict, data is stale, or a decision depends on the
person's intent, surface the uncertainty and ask a bounded question.

## Target direction versus shipped behavior

This document defines the target product contract for workspace stewardship. It does not imply that
every workspace or capability above is shipped. The implementation log, code, migrations, tests,
and deployed evidence determine the current slice; plans and pull requests name which parts of the
doctrine they deliver and which remain explicit follow-ups.

### Workspace chat delivery

Each workspace has its own conversation, including Orchestrator. Save a person's message in the
destination channel before confirming it. An authorized agent on the person's existing
subscription can answer as soon as its host supports it. Otherwise keep the message queued
for that workspace's next upkeep and show that state in the conversation. Opening the chat
only reads the transcript. Never fall back to metered model inference. A chat request does
not start a full upkeep run or authorize changes to workspace records.
