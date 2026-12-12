# Repository documentation

[PR #424 — Refresh repository documentation](https://github.com/coopersully/personal-os/pull/424) targets main.
This Markdown task record applies only to this assignment. The [standing tracking rules](../engineering/work-context.md) remain in effect for other work.

## Acceptance checklist

- [x] Reconcile main and preserve current product naming, hosted beta status and runtime identifiers.
- [x] Check the branded overview, delivered workspaces, setup, clients and navigation against current sources.
- [x] Clarify contributor tracking, review and verification obligations. Retain privacy, conduct and licensing guidance.
- [x] Verify private disclosure instructions and preserve dependency maintenance guidance.
- [x] Exercise public links, assets, failure cases and repository checks. Review the complete diff.
- [x] Prepare the existing draft for publication on `cooper/coo-273-repository-documentation` against `main` with this task link.
- [ ] Obtain independent review and successful [checks on the published draft](https://github.com/coopersully/personal-os/pull/424/checks).
- [ ] Resolve any remaining metadata and full verification gates before merge.

## Decisions and evidence

- The [implementation log](../product/implementation-log.md) and [client guides](../../README.md#clients-and-integrations) distinguish delivered features from the [target design](../product/master-design.md). Main already contained the commercial and trademark corrections required by the [naming contract](../product/naming.md).
- Follow [local setup](../local-development.md#environment-setup) for existing branches. The [security policy](../../SECURITY.md) points to current audit exceptions and keeps historical patch guidance separate.
- `bash .codex/scripts/check.sh` exited 0, including isolated setup tests for dirty checkouts, divergent commits and unavailable remotes.
- `node --test --test-concurrency=1 scripts/public-docs.test.mjs` passed 6/6. All 35 local references were tracked. In temporary copies, a missing image, a missing document and an invalid heading each failed exactly one test. Run this standalone check when changing public links.
- `pnpm exec biome check scripts/public-docs.test.mjs` and `git diff --check` exited 0. GitHub reported private vulnerability reporting enabled. The signed-out form redirected to sign-in and the historical policy returned HTTP 200. No disclosure was submitted.

## Remaining dependencies

- `bash .codex/scripts/check-pr-body.sh` with the proposed Work map exited 1 because the task row requires a Linear issue. This assignment uses Markdown. The unchanged validator remains a merge blocker.
- Use the draft checks for lint, type checking, tests and builds while the shared host is busy. Full [delivery verification](../engineering/delivery-verification.md) is required after review. The previous local nginx port failure has no confirmed result on this revision. Draft checks alone cannot establish browser or desktop acceptance.
