---
name: personal-os-knowledge-base
description: Find, apply, and update nohmi's authoritative engineering-facing product, architecture, design, deployment, release, MCP, and development documentation. Use when implementation, review, planning, or debugging needs durable repository context or reveals behavior future engineers and agents must know.
---

# personal-os knowledge base

Use current repository docs as durable product and engineering truth. Do not infer behavior from
code names, an old PR, or a historical plan when a current document exists.

## Route to the narrowest current docs

For unfamiliar work, begin with `docs/engineering/agent-context.md`. For a development-network
assignment, also read `docs/engineering/autonomous-development.md` and preserve the assigned role.

| Need | Read |
| --- | --- |
| System boundary and technology | `docs/architecture/0001-system-shape.md`, `0002-technology.md` |
| Finance invariants | `docs/architecture/0003-finance-intelligence.md` |
| Four workspaces and their interfaces | `docs/product/workspaces.md` |
| Workspace stewardship product doctrine | `docs/product/workspace-stewardship.md` |
| New workspace steward charter | `docs/product/workspace-charter-template.md` |
| Workspace stewardship architecture | `docs/architecture/0004-workspace-stewardship.md` |
| User Knowledge product contract | `docs/product/user-knowledge.md` |
| User Knowledge architecture | `docs/architecture/0005-user-knowledge.md` |
| General SMS inbox and workspace notifications | `docs/product/texting-operations.md`, `docs/architecture/0006-texting-inbox.md` |
| Per-workspace settings and maintenance guidance | `docs/product/workspace-settings.md` |
| External agent scheduling | `docs/product/automation-hosts.md`, then `docs/mcp.md` |
| Product scope and acceptance | `docs/product/mvp.md`, then the relevant master-plan section |
| Product model and interaction contract | `docs/product/master-design.md`, `experience-standards.md` |
| Product and internal naming | `docs/product/naming.md` |
| Challenged assumptions and safety gates | `docs/product/assumptions-audit.md` |
| Current delivery record | `docs/product/implementation-log.md` |
| Brand and experience principles | `docs/design/foundations.md` |
| UX refinement and design-rule governance | `docs/design/governance.md` |
| UI system and page behavior | `docs/design/system.md`, relevant file under `docs/design/pages` |
| Which renderer owns this browser URL locally and in release? | [Expo route matrix](../../../docs/engineering/expo-web-migration.md#browser-route-and-release-matrix) |
| Which UI layer owns an interaction? | [Renderer ownership and UI composition](../../../docs/engineering/code-placement.md#renderer-ownership-and-ui-composition) |
| Where should shared logic or a new package live? | [Shared utility placement](../../../docs/engineering/code-placement.md#where-shared-utilities-belong) |
| Which imports may cross a package boundary? | [Dependency direction](../../../docs/engineering/code-placement.md#dependency-direction) |
| Feature ownership and composition seams | `docs/engineering/feature-ownership.md` |
| Database rollout | `docs/engineering/database-migrations.md` |
| Settings UI (shared across all Settings routes) | `docs/engineering/settings-ui-standards.md`; control decision table in `docs/design/pages/settings.md`; native reference observations in `docs/design/references/system-settings/README.md` |
| Product portfolio, cross-epic decisions and PM check-ins | Repository `nohmi-project-manager` |
| Epic planning, oversight and network launch | Repository `oversight`, `docs/engineering/epic-delivery.md`, repository `oversight` workflow |
| PR author/reviewer rules | `docs/engineering/pr-rubric.md` |
| Code placement and verification efficiency | `docs/engineering/code-placement.md`, `docs/engineering/verification-efficiency.md` |
| Acceptance gates, code standards and migration exceptions | `docs/engineering/acceptance-contract.md`, `docs/engineering/code-standards.md` |
| Public MCP contract | `docs/mcp.md` |
| Hosted operations | `docs/deployment.md`, `deploy/mac-mini/continuous.md` |
| Releases | `docs/releasing.md` |

Read only the relevant sections and the repo-local implementation skills for the changed surface.

## Keep durable truth current

Update the nearest current doc in the same change when behavior, source-of-truth ownership, API/MCP
contracts, authorization, policy levels, connector capability/freshness, synchronization,
deployment, recovery, or established engineering patterns change.

Durable knowledge is information a future contributor needs to avoid guessing. Keep transient
progress in the Markdown checklist with GitHub PR evidence. Sync to Linear only on request.
Keep commands and operational contracts in current docs and implementation details in code and tests.

Do not promote `docs/product/master-plan.md` intent to shipped truth without checking the
implementation log and code. When docs disagree, identify the conflict, resolve it from current code
and authoritative contracts, then update the misleading current doc rather than silently choosing.

The workspace-stewardship doctrine is a target product contract. When applying it, name the target
capability separately from the current implementation slice. A client prompt, coding-agent skill,
or proposed plan is not evidence that the runtime capability has shipped.

When a product discussion settles a durable goal, workspace responsibility, interface, knowledge
rule, safety boundary, or naming decision, update the nearest canonical document before treating the
conversation as complete. Do not record implementation delivery when the change documents target
scope only.

## Completion gate

- Read the current docs that govern the change.
- Confirm code, tests, and docs describe the same contract.
- Update the implementation log only for meaningful delivered capability or changed project state,
  not routine refactors.
- Keep secrets, PII, provider payloads, private reasoning, and ephemeral debugging evidence out of
  docs.
- Link updated current docs in the PR work map.
