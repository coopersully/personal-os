# nohmi contributor skills design

> Historical proposal adapted to current names. The current workflow guide and work-context.md govern routing and authority.

- Status: Approved
- Date: 2026-08-12

## Outcome

Publish reusable nohmi contributor workflows in `.agents/skills` so independent
people and agents can make repository changes with the same architecture, quality,
Linear tracking, and pull-request conventions.

## Public bundle

The branch adds these skills and their required `agents`, `references`, and `scripts`
files from the reviewed contributor-skill source:

| Area | Skills |
| --- | --- |
| Repository guidance | `personal-os-knowledge-base`, `nohmi-feature-design`, `linear-context` |
| Product QA | `personal-os-qa` |
| Linear delivery | `linear-context`, `linear-work-sync`, `linear-janitor` |
| Pull-request lifecycle | `catchup`, `create-pr`, `pr-briefing`, `pr-shepherd`, `resolve-pr-comments`, `review-pr` |
| Release visibility | `personal-os-deploy-status` |


## Exclusions

- Maintainer-only project coordination and scheduled-task workflows.
- Personal cross-repository branch-ownership and worktree workflows.
- Individual work-queue views that are not shared contributor standards.
- Personal task IDs, automation prompts, local paths, credentials, and private delivery context.

The pre-existing implementation and design skills already on `main` remain unchanged.

## Safety and quality contract

- Every public workflow uses repository evidence and keeps secrets, provider payloads, personal data,
  and private reasoning out of public output.
- GitHub-mutating workflows retain explicit authorization gates and re-read changed public artifacts.
- Quality and deployment workflows distinguish local validation from live production evidence.
- Scripts ship only with their focused tests and are validated before the PR is opened.

## Verification

1. Validate every included skill's frontmatter and directory structure.
2. Run focused tests for included Python helpers.
3. Run repository checks proportionate to this documentation-and-script-only change.
4. Inspect the PR diff to confirm it contains only the approved bundle and no excluded workflow.
