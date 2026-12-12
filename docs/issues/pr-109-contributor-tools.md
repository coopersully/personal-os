# Contributor tools

[PR #109 — Contributor tools](https://github.com/coopersully/personal-os/pull/109) targets main.
This checklist tracks this assignment under the explicit Markdown exception.

## Sources and acceptance

- [x] Reconcile the August contributor and guardrail proposals with current main, review feedback, the [PR rubric](../engineering/pr-rubric.md), [work context](../engineering/work-context.md) and [external boundary contract](../engineering/external-boundary-reliability.md). Preserve current skill names, tracking authority and fixture QA.
- [x] Keep contributor guidance, issue intake and PR template consistent with those contracts.
- [x] Review advisory automation, dependency updates, runtime dependency review and scheduled SARIF workflows separately from validation.
- [x] Exercise every skill directory, metadata and nested files. Reject new machine paths and private branch examples. Test ordinary prose changes in the repository job without requiring an install.
- [x] Run positive and negative fixtures, static checks, formatting and lint. Record evidence and limitations.
- [ ] Confirm type checks, builds and applicable acceptance jobs on the final candidate.
- [x] Publish a fast-forward update to the existing PR and verify the Work map, head, base and changed files.
- [ ] Recheck pending hosted results and any new review findings before merge.
- [ ] Confirm provider permissions, scheduled execution and result delivery after authorized integration.

## Dependencies and risks

The original PR head predates current routing and verification. The first local merge exposed a scan gap in prose-only CI and missed Linux home paths and repository-specific skills. Existing hosted results belong to the old head. Metadata checks requiring a tracker may block merge.

## Verification

- The regression fixtures caught both previously missed path examples, including the prose-only change. The scan covers literal references and cannot guarantee that all content is safe to share.

The current workflow guide replaces the superseded GitHub-first proposal. This checklist replaces both historical task lists. The PR template keeps the standard Work map for other work.

The [guardrail design](../implementation/specs/2026-08-13-public-repository-guardrails-design.md) covers provider failures. Scorecard uses job-scoped permissions. The reviewer follows the current deployment tree.

## Publication evidence

- [x] The first published revision `350e38a9` targeted main. GitHub returned the Markdown Work map and all 22 file blobs matched the local commit. All eight earlier review threads were resolved. Source CI selected full verification. This checklist update requires a fresh head check.
- [x] `RAYON_NUM_THREADS=1 pnpm lint` passed with 503 warnings and 129 informational diagnostics across 2,908 files. The focused Biome check reported no findings.

- [x] `bash .codex/scripts/check.sh` passed. `pnpm test:public-agent-skills` passed 4/4 and `pnpm check:public-agent-skills` passed for 32 skills. Biome passed on the three new scripts and package manifest. No product UI changed.
- [x] `actionlint` passed all eight workflows. Offline zizmor 1.29.0 on the three new workflows reported zero findings at medium severity and confidence, with five suppressed. All new action references use full SHAs.
- [x] Schema validation passed for Dependabot, both forms, issue routing and CodeRabbit after removing the unsupported polling timeout. The CodeRabbit v2 schema SHA-256 was `6cbca953e776f50d622952dd3cb23d009e278ef8d77a7269472610f54edda68a`.
- [ ] Shared local runner admission returned 75. The local type check and build could not start. Await hosted type checks, build and acceptance evidence. Complete verification is required before merge.
- [ ] The standard Work map validator requires a concrete tracker issue. This assignment uses the Markdown link instead. Leave the gate intact and reconcile before merge.
