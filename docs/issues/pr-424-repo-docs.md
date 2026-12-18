# Repository documentation

[PR #424 — Refresh repository documentation](https://github.com/coopersully/personal-os/pull/424) targets main.
This Markdown task record applies only to this assignment. The [standing tracking rules](../engineering/work-context.md) remain in effect for other work.

## Acceptance checklist

- [x] Reconcile main and preserve current product naming and runtime identifiers.
- [x] Check the branded overview, delivered workspaces, setup, clients and navigation against current sources.
- [x] Clarify contributor tracking, review and verification obligations. Retain privacy, conduct and licensing guidance.
- [x] Verify private disclosure instructions and preserve dependency maintenance guidance.
- [x] Exercise public links, assets, failure cases and repository checks. Review the complete diff.
- [x] Publish the existing draft on `cooper/coo-273-repository-documentation` against `main` with this task link.
- [ ] Obtain independent review and successful [checks on the published draft](https://github.com/coopersully/personal-os/pull/424/checks).
- [ ] Resolve any remaining metadata and full verification gates before merge.

## Decisions and evidence

- The [implementation log](../product/implementation-log.md) and [client guides](../../README.md#clients-and-integrations) distinguish delivered features from the [target design](../product/master-design.md). Main already contained the commercial and trademark corrections required by the [naming contract](../product/naming.md).
- Follow [local setup](../local-development.md#environment-setup) for existing branches. The [security policy](../../SECURITY.md) points to current audit exceptions and keeps historical patch guidance separate.
- `bash .codex/scripts/check.sh` exited 0, including isolated setup tests for dirty checkouts, divergent commits and unavailable remotes.
- `node --test --test-concurrency=1 scripts/public-docs.test.mjs` passed 6/6. All 35 local references were tracked. In temporary copies, a missing image, a missing document and an invalid heading each failed exactly one test. Run this standalone check when changing public links.
- `pnpm exec biome check scripts/public-docs.test.mjs` and `git diff --check` exited 0. GitHub reported private vulnerability reporting enabled. The signed-out form redirected to sign-in and the historical policy returned HTTP 200. No disclosure was submitted.

## December 12 follow-up

- [x] Correct the README from beta to invite-only alpha. The [landing page](../../apps/web/src/features/public-site/landing.tsx), [About page](../../apps/web/content/public/about.html) and [guide](../../apps/web/content/public/docs.html) all describe alpha. Production [registration](../deployment.md) remains invite-only.
- [x] Review [hosted checks for `7ab2276d`](https://github.com/coopersully/personal-os/actions/runs/48998843219). Repository contracts, lint, all six Node test shards, type checking, build and Node quality passed. The [contract log](https://github.com/coopersully/personal-os/actions/runs/48998843219/job/150710489371) shows both nginx HTTPS redirects and static output serving passed. The earlier local missing port was not reproduced in that run. Its cause remains unknown.
- [x] Rerun the six public document tests after correction. All six passed. A separate comparison confirmed all four release labels agree, the registration setting matches and all 12 local checklist links resolve.

## Remaining dependencies

- The [metadata job](https://github.com/coopersully/personal-os/actions/runs/48998866105/job/150710504407) could not validate the Work map. The local validator exited 1 on the Markdown task row. Recheck the published Work map after [PR #575 — Markdown tracking](https://github.com/coopersully/personal-os/pull/575) lands.
- The [draft CI gate](https://github.com/coopersully/personal-os/actions/runs/48998843219/job/150749420868) failed because the draft skipped full source verification. Browser and desktop checks remain unverified. Obtain independent review and complete [delivery verification](../engineering/delivery-verification.md) on the final revision before merge.
