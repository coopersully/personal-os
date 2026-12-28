# Feature ownership and parallel development

## Purpose

nohmi has several composition roots that must remain stable while
independent product domains evolve. This document is the source of truth for
parallel worktree ownership. It complements the system boundary in
[`ADR 0001`](../architecture/0001-system-shape.md).

## Worktree rules

1. Every feature task starts from the latest `main` in its own worktree and
   branch. Feature tasks never push directly to `main`.
2. A feature task owns its paths below. A change outside those paths needs an
   Integration owner review before it is made.
3. Every branch rebases on current `main` immediately before opening its PR.
   Resolve migration ordering during that rebase. Follow the
   [database migration policy](database-migrations.md): once a migration is
   published to a shared branch or applied outside a private worktree, it is
   append-only.
4. A feature is complete only with its domain contract, API behavior, typed
   client surface, UI state handling, audit behavior for mutations, and tests.
   Complete frozen-candidate verification is required before merge under
   [delivery verification](delivery-verification.md); early handoffs identify remaining evidence.
5. Provider material is a projection, not a local replacement. Provider
   failures, stale data, missing capability, and reconnect state must remain
   visible to the user and caller.

## Path ownership

| Owner | Primary paths | Explicitly does not own |
| --- | --- | --- |
| Finances | `apps/mobile/src/features/finances`, `apps/web/src/features/finances` (detailed tools), `apps/api/src/routes/finances.ts`, `apps/api/src/finance`, `packages/domain/src/finance.ts`, `packages/api-client/src/features/finances.ts`, `apps/mcp/src/tools/finances.ts`, `packages/connectors/src/plaid*` | Sessions, generic OAuth, Today composition, global navigation |
| Mail | `apps/mobile/src/features/mail`, `apps/api/src/routes/mail.ts`, `apps/api/src/mail`, `packages/domain/src/mail.ts`, `packages/connectors/src/google/mail.ts`, `packages/connectors/src/icloud-mail*` | Google OAuth core, Calendar provider adapter, Today composition |
| Tasks | `apps/mobile/src/features/tasks`, `apps/api/src/routes/tasks.ts`, `apps/api/src/routes/task-lists.ts`, `apps/api/src/routes/task-projects.ts`, `apps/api/src/tasks/service.ts`, `apps/api/src/tasks/list-service.ts`, `apps/api/src/tasks/project-service.ts`, `packages/domain/src/task.ts`, `packages/domain/src/task-organization.ts`, `packages/api-client/src/features/tasks.ts`, `apps/mcp/src/tools/planning.ts` | Reminder lifecycle, Today composition, global navigation, generic Add menu, physical database extraction |
| Reminders | Reminder screens in `apps/mobile/src/features/tasks`, `apps/api/src/routes/reminders.ts`, `apps/api/src/tasks/reminder-service.ts`, `packages/domain/src/reminder.ts`, `packages/api-client/src/features/reminders.ts`, `apps/mcp/src/tools/reminders.ts` | Task/List/Project lifecycle, Prompt migration, Today composition, global navigation |
| Tracking | `apps/mobile/src/features/rituals`, `apps/api/src/routes/rituals.ts`, `apps/api/src/today/ritual-service.ts`, `packages/domain/src/ritual.ts`, `packages/api-client/src/features/rituals.ts`; future Tracking adapters | Tasks, Reminders, Today composition, global navigation, provider health bridges |
| User Knowledge | `apps/mobile/src/features/knowledge`, User Knowledge route/service modules, `packages/domain` knowledge and context contracts, typed client and MCP adapters | Workspace ledgers, domain playbooks, action policy, provider records |
| Settings/Auth | `apps/mobile/src/features/settings`, `apps/mobile/src/features/auth`, `apps/api/src/routes/auth.ts`, `apps/api/src/auth`, `apps/api/src/security.ts`, account and token contracts | Feature-specific mail/calendar/finance workflows |
| Calendar | `apps/mobile/src/features/calendar`, `apps/api/src/routes/calendar.ts`, `apps/api/src/calendar`, `packages/domain/src/calendar.ts`, `packages/connectors/src/google/calendar.ts`, `packages/connectors/src/icloud-calendar*` | Google OAuth core, Today composition, mail provider adapter |
| Texting | `apps/mobile/src/features/settings/texting.tsx`, `apps/api/src/routes/texting.ts`, `apps/api/src/texting`, `packages/domain/src/texting.ts`, `packages/connectors/src/twilio.ts`, `packages/api-client/src/features/texting.ts`, `apps/mcp/src/tools/texting.ts` | Workspace ledgers/playbooks, domain policy decisions, account authentication, global navigation, migration journal |
| Integration | app/API/MCP composition roots, global navigation, Today, Reviews composition, shared shadcn primitives, shared style tokens, migration journal | Feature-specific implementation details owned above |

The following are Integration-owned until they are reduced to thin registries:

- The typed workspace/navigation-owner manifest is the source of truth for the
  four workspace defaults plus Today and route-to-sidebar ownership. Feature routes must
  register an owner or explicitly use the account-utility owner; they must not
  infer sidebar composition from a leaf route.

- `apps/mobile/src/app/_layout.web.tsx`, `apps/mobile/src/features/shell` and `apps/web/src/web-pages.tsx`
- `apps/api/src/app.ts`
- `apps/mcp/src/server.ts`
- `packages/api-client/src/client.ts`
- `packages/connectors/src/google.ts`
- `packages/database/src/schema.ts`, `packages/database/src/schema/columns.ts` and `packages/database/migrations/meta/_journal.json`

Feature owners may add new feature modules freely. The Integration owner wires
those modules into the composition roots, which keeps parallel feature branches
from repeatedly conflicting on the same file.

### Tasks domain boundary

Tasks owns four distinct concepts:

- a **View** is a query (`today`, `upcoming`, `scheduled`, `completed`, `cancelled`, or `trash`) and
  owns no material;
- a **List** is a persistent organizational context, including the one protected system Inbox;
- a **Project** is a finite outcome inside exactly one List;
- a **Task** is one independently completable action in exactly one List and optionally one
  same-List Project.

The web uses the canonical URL model `view | list + optional project`: a View excludes container
selection, a Project implies its List, and Inbox is `/tasks` without a generated identifier. Task
lifecycle (`open`, `completed`, `cancelled`), timing (`dueAt`, `scheduledAt`), container
availability, and deletion are independent axes.

`packages/database` currently stores Task rows in `reminders` beside Reminder rows, with Task-only
columns protected by checks and foreign keys. That is a transitional physical boundary, not shared
domain ownership. Task services must query `kind = 'task'`; Reminder services retain their own
contract. Physical extraction is Integration/database-migration work and cannot begin until the
compatibility observation gate in the Tasks and Tracking design is satisfied.

Lists, Projects, and Tasks are local-only in v1. Their public `MaterialSourceReference` is derived
from stable entity ID and revision (`provider: local`, no account), not accepted from callers or
stored as a second provenance record. A future provider-backed container requires a new reviewed
storage and source contract.

The target Tasks workspace performs a one-time external-provider import and becomes authoritative
for subsequent work. The person may explicitly re-trigger that heavily rate-limited migration;
stable source identity and deduplication add new commitments without silently overwriting
nohmi-owned edits, while conflicts enter review. Continuous inbound and bidirectional multi-provider
synchronization remain possible later extensions, not current requirements. The durable container
above Projects remains required; **Lists** is the provisional user-facing label and may change
without changing the model.

The completed [Tasks workspace charter](../product/tasks-workspace-charter.md) maps this shipped foundation and
its explicit follow-ups to the workspace-stewardship doctrine. It does not turn the unimplemented
maintenance, question, learning, status, or review layers into Integration-owned behavior.

## Workspace stewardship ownership

A workspace owner owns the semantics of its steward: living ledger, researched expert playbook,
definition of maintained, rulebook, surgical operations, maintenance-step graph, questions and
proposals, knowledge contract, memory saved from answers, health/advisory model, review artifact, and domain status. These
contracts stay in the domain's normal paths and are described in a completed
[`workspace steward charter`](../product/workspace-charter-template.md).

Integration may own generic durable maintenance infrastructure such as run/step identifiers,
leases, fencing, idempotency, retry history, terminal settlement, and shared result envelopes. It
does not own domain judgment. A shared service must not decide what counts as a Finance transfer, a
Mail response obligation, a Calendar conflict, a healthy budget, or a useful recommendation.

Parallel workspace branches should deliver independently testable vertical slices and list shared
schema, migration-journal, registry, and composition-root changes as explicit Integration handoffs.
Do not move orchestration into an MCP host or coding-agent skill to avoid those seams. The governing
product and architecture contracts are
[`nohmi workspace stewardship`](../product/workspace-stewardship.md),
[`User Knowledge`](../product/user-knowledge.md), and
[`ADR 0004`](../architecture/0004-workspace-stewardship.md).

User Knowledge owns shared personal facts, relationships, goals, priorities, motives, preferences,
constraints, routines, decisions, reinforcement, promotion, provenance, and the typed personal-context
contract. Workspace owners declare what knowledge a workflow requires and remain responsible for
their own action rules; `apps/api` performs authorized, purpose-bound context assembly. Shared
knowledge never becomes an Integration-owned domain decision or an alternate authorization layer.

Texting owns the shared conversation, consent, delivery, inbound claims, intent routing, child-run
coordination, channel settings, and response composition. A workspace owns every routed operation,
work node, policy decision, and terminal result. Workspace maintainers publish typed notification
intents rather than rendered SMS and never call Twilio or consume the shared conversation directly.

### Review and attention projections

Mail, Calendar, Tasks, and Finances own their review/attention interpretation and native destinations
in `mail-review-projection.ts`, `calendar-review-projection.ts`, `task-review-projection.ts`, and
`finance/work-item-projection.ts`. Mail owns maintenance questions, runs, and inactive rules;
Finances owns cases, approvals, reconnect work, and draft guidance, composing its existing effect
and contextual-question projections. Calendar and Tasks retain their current attention semantics.

`review-projections` supplies the internal row-reader contract, thin provider registry, and mechanical
shared attention/account/profile reads and display helpers. Source identities, row-reader overrides,
and conservative affected-domain/kind declarations remain stable. Each source settles independently:
healthy siblings remain visible, while failed sources make affected counts unavailable rather than
zero. `agent-access-work-items.ts` owns readable-scope enforcement, collection, summaries, ordering,
signed snapshot pagination, and bounded transaction-based search; it owns no domain eligibility,
wording, or destination decisions. Public domain schemas remain unchanged.

## Required seams

### Domain and API

- Domain schemas are the canonical contract. Do not create page-only record
  shapes for provider material.
- Public HTTP behavior is owned by `apps/api`; MCP calls the API and contains
  no business rules.
- A feature-specific route module receives services and common middleware from
  the composition root. It does not construct cross-domain services itself.
- Typed API-client feature modules expose the same contract to web, MCP, and
  tests.

### Connectors

- Google OAuth/token lifecycle is shared infrastructure. Calendar and Mail
  adapters consume it through capability-specific interfaces.
- A connector reports selected accounts/sources, granted capabilities, freshness,
  retry/reconnect state, and provider error. UI never calls a provider directly.
- Read/write capability is checked before a UI, MCP, or agent operation is
  offered or executed.

### External dependencies

- A feature owner owns the capability, domain state, degraded behavior, and repair path for an
  external dependency it introduces.
- Integration owns shared edge deadlines, composition-root wiring, runtime configuration, network
  policy, deployment ordering, and cross-feature infrastructure. A change that adds a credential,
  callback, webhook, host class, protocol, port, queue, or native bridge crosses both ownership
  surfaces.
- The feature and Integration owners use the boundary record in
  [`external-boundary-reliability.md`](external-boundary-reliability.md) to agree on the durable
  commit point and production evidence. Neither side may infer that the other supplied the missing
  runtime contract.

### Agent actions and source links

Every agent mutation declares one policy level:

| Policy | Meaning |
| --- | --- |
| `read_only` | No mutation is allowed. |
| `preview` | Return a proposed action and exact candidate set only. |
| `approve_each` | A user must approve the individual action. |
| `approved_rule` | A user-created, enabled rule permits a bounded mutation. |

Every projection, proposal, or cross-domain link carries a
`MaterialSourceReference`: provider, account, remote ID, revision, and source
type. Mutations must emit an audit record with actor, policy, source reference,
and redacted before/after state.

## Integration queue

Feature work must not directly add cross-domain behavior to Today, the global
Add menu, or a generic routine catalog. Each feature instead supplies a typed
candidate/proposal surface. The Integration owner composes these after the
vertical features are independently verified.

This preserves a single source of truth for data, a single policy decision point
for agent actions, and predictable review/merge order.

## Shipping verification policy

For an authorized ship-it run, follow [delivery verification](delivery-verification.md): converge review
with focused checks, freeze/commit the candidate, then obtain complete local or equivalent hosted
verification. This replaces duplicate full-suite invocations in the steps above; it does not waive
any required check, unexplained failure, or issue-specific acceptance. Local `pnpm verify` uses the
shared host runner. Metadata-only changes refresh metadata gates, not unchanged source verification.
