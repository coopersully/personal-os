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
- The workspaces' own iPhone apps are `noMail`, `noTasks`, `noCalendar`, `noFinances` and `noNotes`. Inside
  nohmi the workspaces keep their plain names.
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
- Use `docs/product/glossary.md` for product vocabulary and `docs/knowledge/README.md` for the dated
  decision log, current master plan and open questions from product conversations.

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

## Work tracking

- Follow [work context](docs/engineering/work-context.md#mandatory-tracking-lifecycle) for all
  durable work. Reuse one Markdown checklist per effort under `docs/issues/` or
  `docs/engineering/issues/`. Keep progress, remaining tasks, acceptance evidence and blockers
  there. Related PRs and owners can share it using named sections.
- Use the repository `create-pr` workflow and link the checklist in the PR Work map. Verify the
  link and scope. Linear is optional throughout, including dispatch, review and merge.
- Only use Linear on request. Prefer one existing issue per larger effort. Put steps and related PRs
  together. Separate issues only for independently owned or accepted outcomes.
- For Linear access verify `https://linear.app/nohmi`, team `NOH` and the unique live `Nohmi`
  Project. Recheck before every write. Never route elsewhere, use team-only issue creation,
  change unrelated assignments or guess an identity. Skip unavailable or ambiguous sync and
  continue with Markdown. Discussion and read-only review create no tasks.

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
merge; only the Git-verified prose or feature scope in `delivery-verification.md` may omit full stages.
Draft publication and early review use focused checks. The complete local command remains:

```bash
pnpm verify
```

This includes repository mirror checks, lint, type checking, coverage enforcement (95% statements/functions/lines and 94% branches), production builds, and desktop/mobile E2E acceptance tests.

## Frontend Feedback: Five Questions

Before showing any toast, form error, alert or saving state, read `docs/design/feedback.md` and ask
these in order. The first yes decides:

1. Can they already see that it worked? Show nothing. If it can be undone, go to 5.
2. Is it still working? The pressed button says “Saving…”.
3. Is something in the form wrong, or did its save fail? Under the field, or just above Save.
4. Will it stay broken until they do something? An alert on the page, with the fix.
5. Can they undo it, or did it happen out of sight? A toast.

Anything else shows nothing. This applies to settings too; it replaces the old rule that every
settings error must use Sonner.

- In Expo, report through `actionToast` only. Its method (`loading`, `success`, `unseen`, `undoable`,
  `error`, `field`, `problem`) picks the place. Never import `sonner-native` or set a duration.
- New buttons call `usePressFeedback`, custom form footers use `FormFeedback`, custom inputs use
  `FieldProblem`, and pages with their own scroll view place `PageProblems`.
- Say only what is confirmed. OS acceptance is not proof that a notification appeared.
- Pull to refresh shows the pulsing nohmi mark (`PageRefreshMark`) and one toast on failure. Every
  iPhone page that shows data has it; a form holding a draft and a chat do not.
- Tests assert where the message shows, and that no toast appears when none should.

## Decisions

- Before asking a yes or no in the Expo app, read `docs/design/decisions.md`. Every decision is a
  `StackDecision` in `DecisionStack`: one stack, never a list, in a section called Decisions.
- Never draw another decision card, scroll inside one, or ask something above the stack.

## Chat

- Every chat (nohmi and each workspace) is one design from `apps/mobile/src/components/chat`. Read
  `docs/design/chat.md` before changing one, and never draw another bubble or message field.

## Frontend Loading and Motion

Before adding a loading state or an animation in Expo, read `docs/design/loading-and-motion.md`.
Questions 1 to 3 decide what shows while it loads, 4 and 5 whether it moves. In each part, the first
yes decides:

1. Is there something true to show already? Show it at once and refresh quietly.
2. Is this the first load, and will something surely be there? `Placeholder`, or `waiting: true` on a
   picture: the content's shape, the page's color.
3. Might there be nothing to show? Show nothing until it is known.
4. Did the page's key element just get its answer? `KeyElement` fades it in where it stands. One per page.
5. Did something just happen that motion explains? `Arrive`, `DecisionStack`, `Pop` or `MeterFill`.

Anything else appears without motion. Content never pops, bounces or jumps into place.

- Pages in the bar slide in from their own side of it: a page to the right comes in from the right,
  and the page it replaces leaves with it, side by side. Neither covers the other.
  Workspaces fade and never slide. The header and the bar hold still. Records keep the system push.
- Workspaces stay mounted and load ahead of time. Poll through `useShownInterval`, and start
  per-visit work with `useShown`, never on mount.
- Times come from `motion` in `theme.ts`. A tap skips everything but the workspace
  fade, which never holds up a tap. Reduce Motion shows the end state.

## Press and Hold, Swipes

- Before adding a row, a row action or a gesture in the Expo app, answer the five questions in
  `docs/design/press-and-hold.md`. A gesture is never the only way to do something.
- Use `hold` on the shared rows, `HoldPressable` for a row of its own shape and `SwipeRow` for a
  swipe. Never add a second menu, and never repeat the page's list of actions for the row.

## Menus and Choices

- Before adding a menu, picker or dropdown, answer the six questions in `docs/design/menus.md`; the
  first yes wins: one action is a button; on/off is a switch; two fixed short choices show side by
  side (`EnumChoice` with `pair`); a view flipped all day is tabs; a list that grows gets a searchable
  sheet; a short list of values, actions or places is a dropdown.
- Every dropdown is `apps/mobile/src/components/dropdown.tsx`. Never draw another one or use a system menu.
- Rows are one to three words and never repeat the record's name. Put destructive rows last. Color
  belongs to a thing (a workspace, a calendar), never to a plain action.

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
with focused checks, freeze/commit the candidate, then obtain the selected local or hosted
verification. This replaces duplicate full-suite invocations in the steps above; it does not waive
any required check, unexplained failure, or issue-specific acceptance. Local `pnpm verify` uses the
shared host runner. Metadata-only changes refresh metadata gates, not unchanged source verification.
