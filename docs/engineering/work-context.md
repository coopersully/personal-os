# Work context and traceability

## Mandatory tracking lifecycle

Use one version-controlled Markdown checklist for a coherent effort. Linear is optional.
This applies to implementation, docs, prerequisite repairs, review fixes, network assignments
and delivery. Pure discussion and read-only review need no new record.

1. Search existing checklists and PRs first. Reuse the closest dedicated record under
   `docs/issues/` or `docs/engineering/issues/`. Otherwise create `docs/issues/<outcome>.md`.
   Include the intended outcome, current work, remaining steps, dependencies and acceptance tests.
2. Group related surfaces, fixes and PRs as checklist items. Give separately assigned work a stable
   heading and owner so multiple branches can cite the same file without duplicating tasks.
   Keep private chat identifiers, local paths, secrets and raw logs out of public records.
3. Update the checklist with material progress, evidence and blockers in the change that owns them.
   Link the canonical product or engineering docs instead of copying specifications. GitHub owns
   PR and check status. A merged slice alone does not prove the whole outcome or rollout.
4. Follow `create-pr` and the [PR rubric](pr-rubric.md). Verify the record exists, the referenced
   revision is accessible and the contribution matches the diff. Prefer a GitHub blob link pinned
   to the commit holding the record when related PRs could outlive the source branch.
5. Recheck the final diff, acceptance criteria, outstanding work and published Work map before
   handoff. Record completion only for evidenced criteria. Preserve remaining release or adoption
   checks and the responsible owner.

## Required PR Work map

```markdown
## Work map

- Project: nohmi — simplify task tracking.
- Task: [Work tracking](https://github.com/coopersully/personal-os/blob/main/docs/issues/markdown-work-tracking.md) — validate Markdown links.
- Reference: [PR rubric](https://github.com/coopersully/personal-os/blob/main/docs/engineering/pr-rubric.md)
```

Use exactly one Work map and at least one Task row. Each task links a Markdown checklist
using a `https://github.com/coopersully/personal-os/blob/<ref>/...` URL. Bare paths
resolve incorrectly in PR descriptions. Prefer a pushed commit SHA for the ref. Use simple path components with letters, digits, underscores, hyphens and dots.
Multiple PRs may link the same checklist. Explain the distinct contribution on each row.
The Project row is optional for Markdown. If present use the format above or the existing
Nohmi Project link. The offline check validates link syntax and repository scope.
Reviewers verify linked revisions, headings and contents.

Existing `[NOH-123](https://linear.app/nohmi/issue/NOH-123)` links remain valid if the key
matches. An issue-only map must include the Nohmi Project row. Do not invent IDs or use a GitHub
issue as the task. No Linear login, quota, milestone, backlink, status or sync is required for
intake, dispatch, review, publication, merge or completion.

## Optional Linear use

Use Linear only when requested. Use the repository `linear-context` and `linear-work-sync`
skills. Search for a matching effort before creating anything. Prefer one issue per larger
outcome and keep its phases, acceptance checks, implementation details and PR list together.
Split only when work needs genuinely independent ownership or acceptance. Never create a parent
and a set of child tickets just to mirror a checklist.

Verify the dedicated nohmi workspace, team NOH and unique active Nohmi Project before a write.
If identity, authorization or capacity is missing, skip the write, disclose the gap and continue
with Markdown. Never fall back to another project or change unrelated assignments or taxonomy.
For an explicitly requested sync, mark an effort complete only when all its acceptance criteria
are met across all associated PRs.

## Coordination

In agent workflows, an issue, direct task or epic can be a checklist or named section.
Use its path and heading as the identity and link to it from the private ownership record.
For Markdown-only chats use short outcome names without invented keys. Keep existing owners,
grants, role boundaries, private checkpoints, review and verification gates. The
[Today records](../issues/today/README.md) are examples of this practice.
