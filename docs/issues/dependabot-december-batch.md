# December Dependabot batch

Bring the open Dependabot updates into one reviewable change against main, and record which
updates need separate migration work. GitHub owns PR and check status.

## Superseded by the batch PR

- [x] [#181 — Vitest 3 to 4](https://github.com/coopersully/personal-os/pull/181). Main already
  pins Vitest 4.1.11 since [#567](https://github.com/coopersully/personal-os/pull/567); see
  [the Vitest record](pr-181-vitest-update.md). Nothing left to apply.
- [x] [#609 — Vite 8.2.4 to 8.2.6](https://github.com/coopersully/personal-os/pull/609). Its only
  failure was the Work map metadata gate.
- [x] [#592 — tsup 8 to 9](https://github.com/coopersully/personal-os/pull/592). The unchanged API
  and MCP configurations build with 9.0.0; the API bundle keeps its `createRequire` banner. The
  failing Coverage equivalence run is advisory evidence, not a merge gate, and tsup is not used by
  the test runner.
- [x] [#591 — entities 6 to 9](https://github.com/coopersully/personal-os/pull/591) for mobile Mail.
  Its failure was a `semver` audit advisory that main has since resolved. Version 9 is ESM-only;
  `decodeHTMLStrict`, `escapeAttribute` and `escapeText` keep their signatures, and the Expo iOS
  and web export bundles it through Metro.

## Partly applied

- [x] From [#589 — 72 minor and patch updates](https://github.com/coopersully/personal-os/pull/589),
  take the server, connector and tooling updates: `@hono/node-server`, `drizzle-orm`, `drizzle-kit`,
  `pg`, `@types/pg`, `jose`, the MCP SDK packages, `express`, `mailparser`, `@types/mailparser`,
  `nodemailer`, `tsdav`, `twilio`, `libphonenumber-js`, `tsx`, `turbo` and
  `@testcontainers/postgresql`.
- [ ] Remaining #589 updates need their own change. Its CI showed four independent failures:
  - Biome 2.6 adds lint findings across tests.
  - `mdast-util-from-markdown` 2.1.0 breaks the mobile `message-body.tsx` type check.
  - The web entry chunk grows past the 2 MiB PWA precache limit (React 19.3, Base UI, Radix, Vite
    8.4 and related UI updates).
  - Web tests fail on navigation, focus and `pointer-events` (React 19.3 and testing-library).
  - React Native 0.89 and the Expo 58.1 line need native build verification.

## Left for a separate migration

- [ ] [#590 — jsdom 26 to 31](https://github.com/coopersully/personal-os/pull/590). jsdom 31 changes
  accessible-name computation: `Review<span> Merchant 1</span>` is named `ReviewMerchant 1`, so
  queries such as "Review Merchant 1" fail across finance, settings and texting tests. Decide whether
  to adjust markup or tests before upgrading.

## Acceptance

- [x] `pnpm install --frozen-lockfile` and `pnpm audit --prod` pass.
- [x] `pnpm lint` and `pnpm typecheck` pass.
- [x] API and MCP production builds and the mobile export pass.
- [x] Focused unit and PostgreSQL integration tests for the API, MCP, connectors, database, domain
  and mobile Mail: 6,951 of 6,954 passed. The disconnect ledger test times out at 5 s on main too in
  the same sandbox; the two `app.integration` cases passed when rerun with one worker.
- [ ] Hosted CI and frozen-candidate verification before merge.
