# Pull Request Rubric

Every pull request must be small enough to understand, accurate in its description, and safe to
merge. Read the diff and infer intent; never invent context that the request, task record, docs, or
code do not support.

Apply the [acceptance contract](acceptance-contract.md) and [code standards](code-standards.md).
New and materially changed behavior must meet the applicable standards; any migration exception
must be explicitly approved, scoped, owned and time- or release-bounded. Record applicable gate
and standard IDs, evidence, unresolved gaps and exception references in the existing PR/review
record. Legacy divergence alone does not justify new violations or unrelated wholesale rewrites.
The acceptance contract distinguishes merge readiness from production acceptance; current shipping
tools are not evidence that every new policy gate is mechanically enforced.

## Work identity

Follow [work context](work-context.md). Link the Markdown checklist and describe this PR’s
contribution. Several PRs can advance the same effort. Use a concise `cooper/<subject>` branch.
Existing nohmi issue links remain valid. Linear access and synchronization are optional.

## Non-negotiable merge gates

Before a PR is ready for review or merge:

1. **PR Work map validation** inside **CI required** must pass. Check the linked record
   and the acceptance scope against the actual change.
2. **CI required** and every selected scoped job must pass. This includes repository contracts,
   lint and formatting, types, coverage at the configured floor, production builds, browser
   acceptance, native desktop compilation, and infrastructure checks when affected.
3. New behavior has focused tests for its success, failure, and user-facing paths; a global coverage
   percentage is not a substitute.
4. The PR accurately describes why the change is needed, what changed, exact validation,
   documentation impact, linked work, and known risks.
5. Behavior, API, authorization, MCP, connector, synchronization, deployment, and operational
   changes update the nearest current documentation in the same PR.
6. The diff excludes unrelated formatting, refactors, generated output, secrets, and user-owned
   changes.

## Title

Name the change at the highest useful level of abstraction:

| Change | Pattern | Example |
| --- | --- | --- |
| New concept or large feature | concise noun phrase | `Workspace switching` |
| Targeted capability | short imperative phrase | `Add rate limits to agent tokens` |
| Bug fix | shortest clear statement | `Fix expired session refresh` |
| Refactor or maintenance | name the result | `Simplify connector retry policy` |
| Tooling or configuration | name what changed | `Add desktop builds to CI` |

Do not use conventional-commit prefixes or trailing punctuation. Keep enough specificity that a
reviewer unfamiliar with the branch can understand it.

## Description

Use these required top-level sections. Include **Scope and limitations** only when it adds a real
non-goal, risk, breaking change, migration concern, or follow-up.

```markdown
## Overview

One or two sentences that stand alone: what changed and why it matters.

## Work map

- Project: nohmi — how this PR advances the project.
- Task: [Work tracking](https://github.com/coopersully/personal-os/blob/main/docs/issues/markdown-work-tracking.md) — validate checklist links.
- Reference: [Current doc](<path-or-url>) — the rule, contract, or behavior needed for review.
- Related: prior PR, discussion, design, incident, or source artifact — only when it changes review.

## Why this change

- **Problem:** the user, product, engineering, or operational problem
- **Safety rules:** compatibility, security, privacy, source-of-truth, rollout, or scope constraints
- **Approach:** the important choice or tradeoff that is not obvious from the diff

## What changed

- Group independently verifiable facts by concern.
- Omit formatting noise and minor renames.

## Documentation

- Updated: [current doc](<path-or-url>) — what durable behavior or rule it now records
- Reviewed — no update required: <why the change does not alter durable behavior or operations>

## Verification

| Check | What it proves |
| --- | --- |
| `pnpm verify` | Repository checks, lint, types, coverage, builds, and acceptance tests pass |

## Boundary analysis

Include this section whenever the change adds or alters an external dependency, credential,
callback/webhook, network path, scheduled handoff, or production-only capability.

- **Durable commit point:** what state is accepted before later work can fail
- **Production disconfirming case:** what could still fail in production while current tests pass
- **Evidence:** which configured, authorized, reachable, bounded, recoverable, observable, and
  verified states this PR actually proves
- **Remaining proof:** the owner and safe action for evidence available only after deployment

### Manual checks

- Step: expected result

### Not covered locally

- Reason, remaining risk, and follow-up

## Scope and limitations

- Intentional non-goals, breaking changes, migration/rollout risks, or deferred work
```

Follow the [Work map format](work-context.md#required-pr-work-map). Include one to three current
references. Boundary analysis is required when applicable. Keep private information out of public
artifacts. Verify existing issue links only as described in the tracking contract.

## Author checklist

- Read `AGENTS.md` and current docs relevant to the changed surface.
- Start from current `main` in a dedicated `cooper/` branch or worktree; never push to `main`.
- Use the repository catch-up workflow for a published branch; do not rewrite shared history merely
  to become current.
- Use `create-pr` to verify the checklist and Work map before and after publication.
- Use changed-file formatting/lint and affected contract checks during iteration; full lint remains
  in the final verification set. Format only owned changed files and inspect the diff.
- Follow [the development handbook](development-handbook.md): draft publication and early review
  use focused evidence; after review convergence, obtain complete verification on the frozen committed
  candidate before merge. Reuse valid local or equivalent hosted evidence, never waive missing stages.
- Verify changed behavior with focused tests as well as the required suite.
- For UI work, state the immediate user job and apply
  [`docs/design/governance.md`](../design/governance.md): diagnose before editing, change the
  responsible layer, and verify realistic states, responsive priority, keyboard, focus, and
  applicable assistive-technology behavior.
- For every changed external dependency, complete the boundary reasoning in
  [`external-boundary-reliability.md`](external-boundary-reliability.md). Separate configuration,
  authority, reachability, bounded execution, recovery, observation, and actual verification.
- Re-read the pushed PR, checks, and linked tasks; do not report local intent as live state.

## Review checklist

Block a PR when it has a correctness, security, privacy, data-integrity, architecture,
accessibility, design-system contract, test, documentation, tracking, or operational gap. Do not
approve with failing required checks or unresolved actionable review threads.

For external boundaries, use the
[external boundary reliability standard](external-boundary-reliability.md). Trace the complete
caller-to-dependency-to-recovery path and ask what could still fail in production while current
tests remain green. Connector changes additionally follow the
[connector reliability contract](connector-reliability.md).

## PR workflow output contract

Any PR-oriented workflow response must make the PR immediately actionable. Use this structure,
omitting only empty non-PR sections:

1. `## Result` — the outcome in one or two sentences.
2. `## Pull request` — include `[Open PR #<number> — <title>](<url>)`, with draft/open state, base,
   and head. For multiple PRs, use a table whose PR column links every PR.
3. `## Tracking` — link the checklist and summarize completed and outstanding work.
4. `## Artifacts` — link every GitHub artifact created, updated, inspected for a decision, or
   blocking completion. Use action labels such as `[Open check](<url>)`, `[Open review](<url>)`,
   `[Open thread](<url>)`, or `[Open commit](<url>)`; never leave bare URLs or raw IDs.
5. `## Actions` and `## Verification` — state what changed and exact command/check outcomes. Link a
   relevant CI run or check when applicable.
6. `## Blockers` — state `None` or list each blocker with an actionable link.

Never invent an artifact URL. If a PR cannot be resolved, say so clearly and preserve a supplied
URL when one exists.

## GitHub enforcement

`main` is intended to require:

- a PR with all conversations resolved and zero mandatory human approvals,
- linear history and a final live base check by the merge owner (GitHub strict updates off),
- **CI required** from GitHub Actions (including Work map validation),
- no force pushes or deletion, and
- enforcement for administrators.

Treat live branch protection as authoritative if it differs from this snapshot.

## Shipping verification policy

For an authorized ship-it run, follow [delivery verification](delivery-verification.md): converge review
with focused checks, freeze/commit the candidate, then obtain the selected local or hosted
verification. This replaces duplicate full-suite invocations in the steps above; it does not waive
any required check, unexplained failure, or issue-specific acceptance. Local `pnpm verify` uses the
shared host runner. Metadata-only changes refresh metadata gates, not unchanged source verification.
