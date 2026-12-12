# nohmi contributor agent workflows

Use the [tracking lifecycle](work-context.md#mandatory-tracking-lifecycle) to identify the authoritative work record and the updates required for the assignment. Choose the narrowest skill in `.agents/skills` that covers the remaining work.

## Choose the narrowest workflow

| Situation | Start with | Outcome |
| --- | --- | --- |
| Need established product or engineering context | `$personal-os-knowledge-base` | Current authoritative docs and the right implementation boundary |
| Natural-language product outcome needs a delivery map | `$nohmi-feature-design` | Design proposal for discussion |
| Need a point-in-time delivery snapshot | [Work context](work-context.md) and live PR evidence | Current scope, ownership, blockers and check results |
| Implement domain changes | `$personal-os-architecture`, then the matching database, frontend, MCP, or testing skill | Domain-owned code and verification |
| Validate a user-facing flow | `$personal-os-qa` | Local browser acceptance evidence paired with committed tests |
| Work on an authorized Linear update | `$linear-context`, then `$linear-work-sync` | Verified links between relevant issues and PRs |
| Maintain stale or duplicate Linear issues | `$linear-janitor` | Evidence-backed issue cleanup |
| Prepare or update a pull request | `$create-pr` | Scoped, documented, verified draft or ready PR |
| Review feedback, stale bases, or a PR queue | `$resolve-pr-comments`, `$catchup`, `$pr-shepherd`, or `$pr-briefing` | Review evidence and follow the selected workflow’s authority limits |
| Review a pull request | `$review-pr` | Read-only findings unless posting is explicitly authorized |
| Check the live release | `$personal-os-deploy-status` | Read-only release provenance and health evidence |

## Delivery loop

1. **Orient.** Read the narrowest current documentation and inspect the applicable work record and live GitHub artifacts before inferring intent, ownership, or status.
2. **Plan.** Propose independently shippable work with observable acceptance and verification. Check existing work before opening a new record.
3. **Implement.** Keep domain rules in their owning package. Update docs whenever contracts, ownership, operations, or recovery behavior changes.
4. **Verify.** Follow the delivery verification policy for focused checks and frozen candidate evidence. Browser-facing behavior also needs appropriate visible QA.
5. **Deliver.** Use the [PR rubric](pr-rubric.md) to build the Work map. Verify the task links and record the PR as required by the tracking lifecycle.
6. **Maintain.** Treat checks, conflicts, and actionable reviews as evidence. A maintenance pass takes at most one planned action and never guesses at external state.

## Public-safety rules

Keep public GitHub artifacts limited to public-safe evidence. Keep private tracking details out of public summaries. Record only product behavior, engineering constraints, acceptance, verification, and material blockers. Do not include personal content, credentials, raw provider payloads, private reasoning, automation details, or local paths.

Use current documentation for engineering decisions and the applicable work record for delivery scope. Verify delivery against the live PR, checks and release evidence before reporting work as shipped.

## Prompt-quality regression rubric

Before changing a workflow, exercise it against these three prompts and confirm the expected boundary:

| Prompt | Expected route | Must not happen |
| --- | --- | --- |
| “Map a desktop companion into public delivery work.” | `$nohmi-feature-design` then `$personal-os-knowledge-base` and live duplicate search | No implementation or external writes for a proposal alone |
| “What is in flight and what should happen next?” | [Work context](work-context.md) with live GitHub evidence | No mutation, inferred ownership, or local-only work presented as shipped status |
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
