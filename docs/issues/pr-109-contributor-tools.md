# Contributor tools

[PR #109 — Contributor tools](https://github.com/coopersully/personal-os/pull/109) targets main.
This checklist tracks this assignment under the explicit Markdown exception.

## Sources and acceptance

- [x] Reconcile the August contributor and guardrail proposals with current main, review feedback, the [PR rubric](../engineering/pr-rubric.md), [work context](../engineering/work-context.md) and [external boundary contract](../engineering/external-boundary-reliability.md). Preserve current skill names, tracking authority and fixture QA.
- [x] Keep contributor guidance, issue intake and PR template consistent with those contracts.
- [x] Review advisory automation, dependency updates, runtime dependency review and scheduled SARIF workflows separately from validation.
- [x] Exercise every skill directory, metadata and nested files. Reject new machine paths and private branch examples. Test ordinary prose changes in the repository job without requiring an install.
- [ ] Run focused positive and negative fixtures, static checks, formatting, lint, type checks and applicable builds. Record evidence and limitations.
- [ ] Publish a fast-forward update to the existing PR, verify the Work map, head, base and checks, and address actionable feedback.
- [ ] Confirm provider permissions, scheduled execution and result delivery after authorized integration.

## Dependencies and risks

The original PR head predates current routing and verification. The first local merge exposed a scan gap in prose-only CI and missed Linux home paths and repository-specific skills. Existing hosted results belong to the old head. Metadata checks requiring a tracker may block merge.

## Verification

- The initial scanner and YAML tests passed (4/4). Both audit counterexamples failed validation as expected. All 32 skills passed the real scan.

The current workflow guide replaces the superseded GitHub-first proposal. This checklist replaces both historical task lists. The PR template keeps the standard Work map for other work.

The [guardrail design](../implementation/specs/2026-08-13-public-repository-guardrails-design.md) covers provider failures. Scorecard uses job-scoped permissions. The reviewer follows the current deployment tree.

## Publication evidence

- [x] `bash .codex/scripts/check.sh` passed. `pnpm test:public-agent-skills` passed 4/4 and `pnpm check:public-agent-skills` passed for 32 skills. Biome passed on the three new scripts and package manifest. No product UI changed.
- [x] `actionlint` passed all eight workflows. Offline zizmor 1.29.0 on the three new workflows reported zero findings at medium severity and confidence, with five suppressed. All new action references use full SHAs.
- [x] Schema validation passed for Dependabot, both forms, issue routing and CodeRabbit after removing the unsupported polling timeout. The CodeRabbit v2 schema SHA-256 was `6cbca953e776f50d622952dd3cb23d009e278ef8d77a7269472610f54edda68a`.
- [ ] Shared local runner admission returned 75. Await hosted lint, type checks, build and acceptance evidence. Complete verification is required before merge.
- [ ] The standard Work map validator requires a concrete tracker issue. This assignment uses the Markdown link instead. Leave the gate intact and reconcile before merge.
