---
name: create-pr
description: Use when preparing, publishing, opening, or materially refining a GitHub pull request for nohmi repository work.
---

# Create a nohmi Pull Request

Create or refine a PR with a verified Markdown task record. Linear is optional. Publication
does not authorize a merge or external tracker writes.

## Core rules

- Target `main` unless the user explicitly names another base.
- Use a `cooper/<short-kebab-description>` branch by default. For a new branch with a known primary
  issue, prefer `cooper/noh-123-<short-description>`.
- Never push directly to `main`, stage unrelated user changes, rename a shared branch for cosmetics,
  merge the PR, enable auto-merge, or alter branch protection.
- Default new PRs to draft unless the user asks for ready-for-review. Preserve the state of an
  existing PR unless the readiness gate supports changing it.
- Detect an open PR for the current branch before creating one. Refine it instead of opening a
  duplicate.
- Follow `docs/engineering/development-handbook.md` and `delivery-verification.md`: focused
  checks support draft publication and review convergence; complete frozen-candidate verification
  is required before merge. Publishing never supplies missing acceptance evidence.
- Keep title/body-only drafting requests read-only: report proposed relationships, but do not create
  or update Linear issues, branches, commits, or PRs.
- Prefer connected GitHub and Linear tools for their records. Use local `git` and `gh` for branch,
  commit, push, current-branch PR discovery, Actions logs, and connector gaps.
## Required context

Read:

- `AGENTS.md`
- `docs/engineering/pr-rubric.md`
- `docs/engineering/work-context.md`
- `docs/engineering/feature-ownership.md`
- the current architecture, product, operations, and feature docs nearest the changed files
- every applicable repository implementation or testing skill

## Workflow

### 1. Orient

1. Run `git status -sb`; resolve the repository, remotes, current HEAD, and base.
2. Fetch the target base without overwriting local work.
3. Look for an open current-branch PR and read its title, body, state, base/head, commits, files,
   task references, review state, and checks.
4. Inspect the merge-base diff with `--stat`, `--name-status`, and the full patch. Inspect untracked
   files separately.
5. Group the diff into coherent user, product, engineering, or operational outcomes. Flag mixed
   concerns that should be split.

If an open PR exists, enter refinement mode: keep its number/URL, update that PR, and never call PR
creation.

### 2. Audit scope, architecture, and docs

- Map changed files to owners and boundaries in `feature-ownership.md`.
- Read and apply the relevant repository skills.
- Fix clear architecture, security, privacy, test, or documentation gaps inside the intended
  changelist.
- Update current docs for behavior, API, authorization, MCP, connector, synchronization,
  deployment, or operational changes.
- Stop for a human decision if a safe fix would materially broaden the requested scope.

### 3. Verify the task record

Follow `docs/engineering/work-context.md`. Reuse a checklist for the effort. Include current
work, outstanding tasks, acceptance evidence and dependencies. Link it from the Work map.
Several PRs may share one checklist. Preserve correct existing issue links. Use Linear skills
only for an explicit request, with no effect on PR eligibility.

### 4. Verify

- Run focused checks while implementing.
- Run changed-file formatting/lint and affected contract checks before pushing; retain full lint
  in final verification. See `docs/engineering/verification-efficiency.md`.
- **Before hosted publication:** retain completed applicable native formatting/import checks for
  the final file bytes, using the existing pinned tool and own configuration. A planned or late
  check is not proof. Validate the exact body with `.codex/scripts/check-pr-body.sh` and verify
  the referenced task and scope before PR creation. Bundle fixture invariant review with
  this pass where applicable; do not add a review panel. If formatting writes, check the final file.
- Reuse authoring evidence only while command/file/tool/config/dependency identity is unchanged and
  no newer relevant failure exists. Do not demand fresh lint solely for a new commit or base.
  Refresh changed or comparison-sensitive inputs and preserve newer failures.
  This does not narrow full frozen-candidate acceptance or grant publication outside assigned scope.
- Early review and draft publication need focused evidence with gaps recorded. After convergence,
  freeze/commit and obtain complete local or equivalent hosted verification before merge.
- Fix failures and rerun the relevant stage, then the required verifier.
- Record every exact command, outcome, what it proves, and any explicitly authorized gap.
- Re-inspect the final diff for unrelated changes, secrets, generated output, and accidental churn.

### 5. Commit intentionally

1. Re-run `git status --short`.
2. Create the intended `cooper/` branch first when HEAD is detached or on `main`.
3. Stage explicit in-scope paths only; review the staged diff and file/line totals.
4. Commit with a concise message describing the outcome.
5. For an unpublished branch, rebase on current base before publishing. For a published/shared
   branch, use the repository catch-up workflow and merge the base without rewriting history unless
   the user explicitly authorizes a rebase and force-push.
6. Preserve append-only migrations and rerun affected verification after conflict resolution.

If the user asked only for a title/body draft or prohibited commit/push, stop before that write and
return the draft.

### 6. Write and publish the PR

- Follow `docs/engineering/pr-rubric.md` and `.github/pull_request_template.md` exactly.
- Use a short, outcome-focused title with no conventional-commit prefix or trailing punctuation.
- Include Overview, the required Work map, Why this change, verifiable What changed bullets,
  Documentation, Verification, conditional boundary analysis, and material limitations.
- Include a Task row for each directly advanced effort and one to three reference links.
- Push with upstream tracking and create a draft PR, or update the same PR in refinement mode.
- Never paste transcripts, private reasoning, secrets, PII, local-only URLs, or unsupported claims.

### 7. Reconcile before handoff

Read the published PR and check its head, base, diff, task links, description, status and CI.
Repair discrepancies within scope. Report published evidence, remaining work and blockers using
the PR rubric. Never claim an unchecked result or require a Linear account.

Read [pressure scenarios](references/pressure-scenarios.md) when changing this skill.

## Shipping verification policy

For an authorized ship-it run, follow `docs/engineering/delivery-verification.md`: converge review
with focused checks, freeze/commit the candidate, then obtain complete local or equivalent hosted
verification. This replaces duplicate full-suite invocations in the steps above; it does not waive
any required check, unexplained failure, or issue-specific acceptance. Local `pnpm verify` uses the
shared host runner. Metadata-only changes refresh metadata gates, not unchanged source verification.
