# AGENTS.md

## Repository Purpose

This repository is the `personal-os` monorepo for the user-facing product `nohmi`; it also stores
personal agent skills and routine definitions. Keep changes small, explicit, and easy to review.

## Product Spelling

- The internal application name is `Personal OS`. Use `personal-os` for repository, package,
  infrastructure and machine identifiers, `PersonalOs` / `personalOs` in code, and `PERSONAL_OS`
  for constants and environment variables.
- The user-facing product name is `nohmi`, always lowercase, including at the start of a sentence.
- This applies to signed-in screens, accessibility labels, notifications, exports, native/PWA
  display names and agent-facing copy. Follow `docs/product/naming.md` and the CS-15 Product
  identity section in `docs/engineering/code-standards.md` when implementing or reviewing names.
- Do not introduce former product names in paths, prose, protocol identifiers, examples, fixtures,
  or agent guidance. The target contains none; remaining current runtime identifiers require an
  explicit hard-cutover migration rather than new compatibility aliases.

## Product Documentation

- Start unfamiliar work with `docs/engineering/agent-context.md`; it maps product decisions to
  authoritative docs and implementation skills.
- Treat `docs/product/master-design.md`, `docs/product/workspaces.md`,
  `docs/product/workspace-stewardship.md`, and `docs/product/user-knowledge.md` as the canonical
  target product contract.
- Treat `docs/product/implementation-log.md`, code, migrations, tests, and production evidence as
  the authority for what is currently shipped.
- When a product conversation settles a durable decision, update the nearest canonical document in
  the same documentation change and keep target scope separate from implementation claims.

## Product Design

- Every workspace and feature should feel inevitable. Before proposing or reviewing what a
  feature does, read `docs/design/principles.md` (and `docs/design/brand-kit.md` for anything
  about how nohmi looks or sounds): benchmark the best apps in the category, keep
  what they do well, denoise the person's life, and make each decision a yes or no.
- Use the `nohmi-feature-design` skill to design a workspace or feature and `nohmi-brainstorm`
  to explore ideas with Cooper.
- Domain skills carry the product intent for specific areas: `nohmi-agent-chat` (agent chat,
  per-workspace channels, automations, async replies), `nohmi-memory`, and `nohmi-rituals`
  (rituals and Today).

## Merge authority

Cooper grants standing authority to the assigned nohmi oversight outcome owner to carry assigned
work and its necessary bounded prerequisites through review, verification and normal protected
merge. Record that source and scope once; do not request separate per-PR or prerequisite merge
permission. Review your own work and delegated implementation before accepting it. Self-review
never substitutes for applicable independent review, eligible approvals or live branch protections.

Honor a read-only, plan-only, draft-only or no-merge instruction, later pause/revocation, and genuine
scope limits. Ordinary contribution owners outside an oversight assignment still need explicit merge
intent such as “get this merged” or “ship it”; preserve an existing grant without asking again.
Assigned workers never merge; their outcome orchestrator owns acceptance and merge. The automation
head never merges. No bypass or deferred auto-merge.

Choose reasonable scope-consistent defaults and continue authorized work without routine
clarification. Ask only when indispensable information cannot be obtained from context or an
explicit platform approval is required; identify the specific missing fact or approval. A necessary
bounded prerequisite is part of the assigned outcome, not a reason to ask for merge permission again.

## Linear Routing

- All skills and installed nohmi role/context wrappers follow the canonical lifecycle in
  `docs/engineering/work-context.md`; it covers implementation, documentation, prerequisite repair
  and review fixes. Helper invocation does not exempt assigned durable work.
- Implementation and durable repository changes MUST be tracked in Linear from intake through
  completion. Match/create the direct Nohmi issue before implementation when possible; reconcile
  already-started work immediately. Update material scope, progress, blockers, PR links and final
  acceptance without repetitive status comments. This standing instruction authorizes bounded
  in-project tracking for assigned work; it does not authorize unrelated taxonomy or assignment changes.
  Pure discussion/read-only review needs no new issue unless it yields assigned follow-up work.
  If Linear is unavailable or ambiguous, preserve work and report the tracking gap; no merge until
  traceability is restored. Do not silently skip tracking.
- This repository belongs exclusively to the `Nohmi` Project in the dedicated `nohmi` Linear workspace (`https://linear.app/nohmi`), team `NOH`. Select and verify the workspace before resolving the project.
- Any Linear issue created from this repository, its branches, commits, pull requests, docs, or task history must be created directly in the live `Nohmi` Project. Repository-derived updates may target only issues already assigned to that Project.
- Never route repository work to `Cooper Sullivan Games`, `Notepad++ for Mac`, `Portfolio`, `Upper Thought`, another Project, or no Project.
- Resolve the unique live `Nohmi` Project identifier before every write. If it is missing or ambiguous, fail closed: make no Linear mutation and report the configuration gap.
- Do not use Linear's `{TEAM}-NEW` GitHub magic-word flow from this repository because the team key alone does not guarantee project placement. Create and validate the Nohmi issue first, then link only that existing issue ID in a branch or pull request.
- Before opening or materially refining a pull request, use the repository `create-pr` workflow. Resolve or create the direct Nohmi issue before PR creation, include the required Work map in the PR body, then add the resulting PR as a structured link on every direct Linear issue.
- An open PR keeps its direct issues `In Progress` unless live Linear metadata exposes a compatible review status. The PR title, body, branch, Linear links, status, and audit record must agree before handoff.
- Workspace-wide read-only portfolio questions are allowed, but repository-scoped skills and automations must filter their issue results to the `Nohmi` Project.

## Autonomous Development Assignments

- Network assignments follow `docs/engineering/autonomous-development.md`. The automation head
  maps and assigns work; orchestrators own acceptance and merging; implementation workers own
  every code change, fix, test, and conflict resolution.
- Keep the head and outcome orchestrators in persistent tasks; use implementation and independent
  read-only review subagents, with one dedicated implementation chat per direct issue and explicit
  worktree isolation for writable work.
  Scoped subagents assist the issue owner; new user-owned chats still require explicit creation authority.
- A head or orchestrator never implements, and a worker never merges or enables auto-merge.
  These boundaries remain in force when invoking another skill, including `ship-it`.
- Only an assigned orchestrator with user-authorized merge scope may merge after all documented
  gates pass, including current independent deep-review acceptance and zero unresolved review threads.
- Ordinary contribution tasks retain their existing workflows unless assigned a network role.

## Codex Local Environment

- The checked-in Codex local environment is `.codex/environments/environment.toml`.
- The environment setup and actions are defined in `.codex/environments/environment.toml` and routed through `.codex/scripts/environment.sh`.
- `.codex/scripts/check.sh` validates the repository-specific Codex environment and lifecycle script syntax.

## Local Runtime

- Use the checked-in lifecycle actions instead of inventing ad hoc background commands.
- `pnpm env:start` runs the current source in a worktree-owned Docker Compose project and remains attached so failures are visible.
- Use `pnpm env:status`, `pnpm env:logs`, `pnpm env:restart`, and `pnpm env:stop` to operate it.
- Compose project names are derived from the repository and canonical worktree path. Docker labels are the runtime registry; there is no shared port-allocation file.
- Each worktree exposes one kernel-selected loopback port. Its browser app, API routes, OAuth callbacks, and MCP endpoint share that origin; PostgreSQL is available only on the project network.
- The primary checkout's ignored `.env` is authoritative. Setup and start synchronize it into Codex worktrees before loading configuration.
- A worktree's ignored `.env.codex.local` stores only its non-secret Compose identity and public origin.
- Start removes projects whose ownership labels belong to this repository but whose roots are no longer in `git worktree list`. `pnpm env:gc` previews that cleanup.
- Stop preserves containers and PostgreSQL data. Purge, or the **Destroy Worktree Runtime** action, deletes the current project's containers, network, and volumes.

## Validation

Apply `docs/engineering/acceptance-contract.md` and `docs/engineering/code-standards.md` to new
and materially changed behavior. Record evidence for applicable requirements; migration exceptions
require explicit approval, bounded scope, an owner and an exit condition. These documents define
policy, not proof that all gates are already automated. Preserve existing role and merge boundaries.

Use `docs/engineering/development-handbook.md` to select the next required step and reuse valid
evidence. Run policy-complete verification on the frozen candidate after review convergence and before
merge; only the Git-verified prose exception in `delivery-verification.md` may omit full stages.
Draft publication and early review use focused checks. The complete local command remains:

```bash
pnpm verify
```

This includes repository mirror checks, lint, type checking, coverage enforcement (95% statements/functions/lines and 94% branches), production builds, and desktop/mobile E2E acceptance tests.

## Frontend Feedback: Sonner Required

- All settings errors and discrete action feedback MUST use Sonner. This includes notification
  tests, connection tests, permission requests, refreshes, native actions, and autosave failures.
- Never add an inline paragraph, status row, Alert, banner, or card for an action's pending,
  success, or failure message. `role="status"` and asynchronous native completion do not exempt it.
- For an asynchronous action, update one Sonner toast from loading to the confirmed outcome.
  Exception: checking off an item from a list row skips the loading toast, because the row's
  check, haptic and leaving motion are its pending feedback; the result toast keeps Undo.
  OS acceptance is not proof that a notification banner appeared; say exactly what is confirmed.
- Cooper's explicit native pull-to-refresh exception: use the standard refreshing spinner and
  one Sonner error on failure, with no loading or success toast. Keep explicit refresh commands
  and other discrete actions on the normal Sonner lifecycle.
- Successful background autosaves stay silent. Actual permission/configuration state and field
  correction/retry controls may remain beside settings; they do not replace Sonner error feedback.
- Regression tests must assert Sonner delivery AND the absence of inline action-result copy.
  Follow `docs/design/feedback.md`; this rule takes precedence over generic inline-alert guidance.

## Frontend Icons

- reicon is the only permitted icon pack. Import every glyph from
  `@/components/icons`; only `apps/web/src/components/icons.ts` may import `reicon-react`.
- Adding a glyph means adding a registry entry under a semantic name, not a local import.
- Third-party brand marks are not icons. Compose `BrandMark` from
  `@/components/brand-marks`, the only module allowed inline `<svg>` or `simple-icons`.
  A brand with no artwork we may ship renders a monogram; never hand-draw a trademark.
- The contract and its rationale live in `docs/design/system.md`; `pnpm lint` enforces it
  through `scripts/check-icon-contract.mjs`.
- Regenerate the application mark with `node scripts/generate-app-mark.mjs` after editing
  `apps/web/public/icon.svg`; never hand-edit a generated PNG.

## External Boundary Reliability

- Before changing any external dependency, callback, webhook, scheduled handoff, network
  requirement, or production configuration, read
  `docs/engineering/external-boundary-reliability.md`.
- Do not treat a present secret, passing mock, healthy process, or valid infrastructure plan as
  proof that an external capability works. Review configuration, authority, transport, time,
  lifecycle, recovery, observation, and production-equivalent evidence separately.
- Work that can outlive its caller must cross a durable handoff and expose honest pending, success,
  and failure states. Record what could still fail in production despite green tests.
- Connector changes also follow `docs/engineering/connector-reliability.md` and keep provider
  timeouts and required ports aligned with the checked production network contract.

## Shipping verification policy

For an authorized ship-it run, follow `docs/engineering/delivery-verification.md`: converge review
with focused checks, freeze/commit the candidate, then obtain complete local or equivalent hosted
verification. This replaces duplicate full-suite invocations in the steps above; it does not waive
any required check, unexplained failure, or issue-specific acceptance. Local `pnpm verify` uses the
shared host runner. Metadata-only changes refresh metadata gates, not unchanged source verification.
