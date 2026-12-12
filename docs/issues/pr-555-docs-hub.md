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
- [x] Confirm hosted type checks, builds, Node quality and public documentation browser cases on `56b8d545`.
- [x] Verify the separate Web briefing weather fix and retained recovery coverage by source inspection.
- [ ] Confirm required CI on a candidate that includes the Web briefing dependency.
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
- Local shared admission returned 75. [Hosted verification on 56b8d545](https://github.com/coopersully/personal-os/actions/runs/48999341223)
  passed `pnpm typecheck`, `pnpm build`, Node quality and the web release candidate.
  Public documentation passed [29 desktop cases](https://github.com/coopersully/personal-os/actions/runs/48999341223/job/150763698316)
  and [28 mobile cases](https://github.com/coopersully/personal-os/actions/runs/48999341223/job/150763698299)
  with the pointer-only hover case skipped on mobile.

## December 12 browser failure

[Desktop shard 4](https://github.com/coopersully/personal-os/actions/runs/48999341223/job/150763698290)
failed at `e2e/release-host-journey.spec.ts:46`. Both Playwright traces reached Today after login,
made no docs requests and recorded a weather 503. The reconnect dialog was open and the
“up next” heading existed under an aria-hidden card, so the role check timed out after 30 seconds.
The traces cannot establish the upstream cause of the 503.

The same case [passed on main](https://github.com/coopersully/personal-os/actions/runs/48904031394/job/150413803127)
at `409f1dad`. The journey, Today, recovery and weather sources are unchanged from that base.

[PR #520 — Web briefing](https://github.com/coopersully/personal-os/pull/520) owns this dependency.
[Commit a02e3db7](https://github.com/coopersully/personal-os/commit/a02e3db736d80b89fb53a6fa93596c4797c3a77c)
installs the weather snapshot fixture only for Vite sign-in. Authentication and Today still run.
The [weather recovery case](https://github.com/coopersully/personal-os/blob/a02e3db736d80b89fb53a6fa93596c4797c3a77c/e2e/weather-recovery.spec.ts)
separately checks that a failed 503 retry keeps the gate open until a successful retry.
The [owner’s verification record](https://github.com/coopersully/personal-os/blob/a02e3db736d80b89fb53a6fa93596c4797c3a77c/docs/issues/today/05-web-today.md)
reports 91 focused tests passed. This does not establish browser acceptance on the docs head.
The dependency is still open and separate from the docs branch.

Scope and focused evidence cover AC-01, AC-02 and part of AC-04, including public naming
(CS-15). Independent review, full verification, protected merge and production acceptance
remain separate. The [PR checks](https://github.com/coopersully/personal-os/pull/555/checks)
are authoritative for the current head.
