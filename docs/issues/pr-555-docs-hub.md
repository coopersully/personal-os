# Docs hub

[PR #555 — Docs hub](https://github.com/coopersully/personal-os/pull/555) targets main.
This Markdown checklist tracks the December 12 follow-up. Sources include the PR,
[public documentation](../engineering/public-documentation.md#public-contract),
[route inventory](../engineering/expo-route-inventory.md) and [brand kit](../design/brand-kit.md).

## Acceptance

- [x] Reconcile main and retain the Paper hub, guide, manifesto, research shelf and policies.
- [x] Preserve all chapter and section links, legacy directories and guide search.
- [x] Keep publication opt-in. Cover the empty shelf and each listed essay in the browser.
- [x] Check unique contents anchors, navigation, generated HTML, SEO, sitemap and static routes.
- [x] Check desktop and mobile behavior, focused tests, formatting and lint.
- [x] Prepare the existing open PR for in-place publication with Markdown tracking.
- [ ] Confirm full application builds, type checks and required CI on the published head.
- [ ] Obtain independent review and full candidate verification before merge.

## Verification and dependencies

The publication list stays empty until Cooper selects essays. Essay writing and waitlist changes
belong to separate work. The existing manifesto link carries no new editorial approval. Legacy
fragment forwarding needs JavaScript. Direct guide links and directory redirects work without it.

- `pnpm exec vitest run --maxWorkers=1 apps/web/src/features/public-site apps/mobile/src/features/finances/setup-flow.test.tsx`
  passed 107 tests in nine files. The existing landing-entry test emitted a React act warning.
- `node --test --test-concurrency=1 apps/mobile/web-host/*.test.mjs` passed 24 tests.
- `pnpm exec biome check` on 23 changed source and data files passed with 15 descending
  specificity warnings in documents.css. `git diff --check` passed.
- A focused Vite stylesheet build and the public export generator produced 15 pages with
  the empty list and 23 with all eight current essays in an isolated fixture. Each output
  passed 45 chapter and section targets, three hub hashes, one malformed hash, six legacy
  redirects and hub/guide canonical, social and structured data checks. Sitemaps contained
  10 and 18 URLs respectively. No fixture content was published.
- One-worker Playwright against the loopback export host with compiled CSS and a minimal
  shell passed 24 hub and guide cases and 16 essay cases across desktop Chromium and
  iPhone 13 emulation. The essay cases ran the same spec with the isolated list. Spot checks
  covered desktop hub and phone article layout. This does not establish production delivery.
- Local shared admission returned 75 while another verifier owned the slot. Check hosted
  types, builds, nginx and complete browser acceptance on the updated branch. The previous
  hosted database shard expected 212 tables and observed 215. Integrated main expects 215.
  No database changes belong to this PR.

Scope and focused evidence cover AC-01, AC-02 and part of AC-04, including public naming
(CS-15). Independent review, full verification, protected merge and production acceptance
remain separate. The [PR checks](https://github.com/coopersully/personal-os/pull/555/checks)
are authoritative for the current head.
