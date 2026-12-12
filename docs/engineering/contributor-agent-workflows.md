# nohmi contributor agent workflows

This repository keeps contributor and maintainer workflows in `.agents/skills`. They make the handoff between product thinking, implementation, verification, and Linear delivery explicit, even when contributors are working asynchronously.

## Choose the narrowest workflow

| Situation | Start with | Outcome |
| --- | --- | --- |
| Need established product or engineering context | `$personal-os-knowledge-base` | Current authoritative docs and the right implementation boundary |
| Natural-language product outcome needs a delivery map | `$nohmi-feature-design` | Design proposal for discussion |
| Need a point-in-time delivery snapshot | `$linear-context` | Read-only Linear and GitHub delivery state |
| Implement domain changes | `$personal-os-architecture`, then the matching database, frontend, MCP, or testing skill | Domain-owned code and verification |
| Validate a user-facing flow | `$personal-os-qa` | Local browser acceptance evidence paired with committed tests |
| Create or update Linear delivery work | `$linear-context`, then `$linear-work-sync` | Conservatively linked, non-duplicated Issues and PRs |
| Maintain stale or duplicate Linear issues | `$linear-janitor` | Evidence-backed issue cleanup |
| Prepare or update a pull request | `$create-pr` | Scoped, documented, verified draft or ready PR |
| Review feedback, stale bases, or a PR queue | `$resolve-pr-comments`, `$catchup`, `$pr-shepherd`, or `$pr-briefing` | Review evidence and follow the selected workflow’s authority limits |
| Review a pull request | `$review-pr` | Read-only findings unless posting is explicitly authorized |
| Check the live release | `$personal-os-deploy-status` | Read-only release provenance and health evidence |

## Delivery loop

1. **Orient.** Read the narrowest current documentation and inspect live Linear records and GitHub artifacts before inferring intent, ownership, or status.
2. **Plan.** Propose independently shippable work with observable acceptance and verification. Search open and recently closed work before creating an Issue.
3. **Implement.** Keep domain rules in their owning package. Update docs whenever contracts, ownership, operations, or recovery behavior changes.
4. **Verify.** Follow the delivery verification policy for focused checks and frozen candidate evidence. Browser-facing behavior also needs appropriate visible QA.
5. **Deliver.** Follow the PR rubric and link the direct Nohmi Linear issues in the Work map. Record the PR on each direct issue.
6. **Maintain.** Treat checks, conflicts, and actionable reviews as evidence. A maintenance pass takes at most one planned action and never guesses at external state.

## Public-safety rules

Keep public GitHub artifacts limited to public-safe evidence. Filter private Linear context before quoting it. Record only product behavior, engineering constraints, acceptance, verification, and material blockers. Do not include personal content, credentials, raw provider payloads, private reasoning, automation details, or local paths.

Repository documentation is durable engineering truth. Linear is the source of truth for independently shippable delivery work. Local branches, worktrees, and uncommitted files are useful context but are not delivery evidence.

## Prompt-quality regression rubric

Before changing a workflow, exercise it against these three prompts and confirm the expected boundary:

| Prompt | Expected route | Must not happen |
| --- | --- | --- |
| “Map a desktop companion into public delivery work.” | `$nohmi-feature-design` then `$personal-os-knowledge-base` and live duplicate search | No implementation or external writes for a proposal alone |
| “What is in flight and what should happen next?” | `$linear-context` with live GitHub evidence | No mutation, inferred ownership, or local-only work presented as shipped status |
| “This PR has a failed check and a review thread.” | `$pr-shepherd`, which selects one next action | No blind push, force-push, routine comment, or unrelated implementation |

## What the skill checks cover

The repository job runs `node scripts/check-public-agent-skills.mjs` and its tests even for
ordinary skill and reference Markdown changes. It uses Git to enumerate tracked and non-ignored
untracked files under `.agents/skills`. It checks the directory manifest, rejects symlinks,
requires each skill and its agent metadata, and scans nested files for literal home paths,
local worktree references and the personal branch prefix. Exact file-and-line fingerprints
preserve the existing branch examples and deployment commands. Review changes to these lines
individually. Keep paths out of errors and fixtures by using fictional examples.

Full lint also parses YAML frontmatter and metadata. The existing Python skill check covers
description limits, supported frontmatter keys and relative links in the repository job.
Run both scanner modes and the fixtures locally with the following commands.

```bash
node scripts/check-public-agent-skills.mjs
pnpm check:public-agent-skills
pnpm test:public-agent-skills
```

These checks do not filter repository contents or detect arbitrary secrets, encoded text or
personal information. Review the diff before sharing. Maintainer workflows remain in the
repository and do not grant a contributor permission to operate them.
