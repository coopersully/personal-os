# Codebase cleanup

On December 26 Cooper asked for an audit of the codebase, its organization, architecture, security and
performance, and for clean, consolidated, modular code. This checklist holds what the audit found and
what was done about it.

## 1. Remove the old web interface

Since December 25 every address opens in the Expo app. Most of `apps/web` was still the old interface:
about 107,000 lines of code and 96,000 of tests that nothing opened.

- [x] Delete the old pages, their components, hooks and tests. `apps/web/src/web-pages.tsx` lists the
  three things the shell still loads: downloads, the Mac app's Settings and the detailed Finance tools.
- [x] Move what only the old router did into the Expo shell: connector returns, setup and Settings links.
- [x] Mark the current page in the Settings list for the Mac app's own pages, and name the detailed
  Finance pages in the window title.
- [x] Prune `styles.css` from 9,349 lines to 2,596, and remove seven packages nothing imports.
- [x] Remove the Mac glass styling that only the old pages used. The detailed Accounts page keeps its
  single-choice institution filter; choosing several at once existed only there.
- [x] Freeze the design kit's component examples as a snapshot, since their sources are gone.
- [x] Point the ownership map, route inventory and design pages at the Expo files.
- [x] Test the shared code directly that only the old pages' tests used to reach: Today's rows, private
  Mail search, account setup, notes, weather, the ritual preview and the detailed Finance page.

## 2. One owner for shared code

- [x] Merge functions that exist in several files into the module that owns them: calendar-date math in
  `packages/domain/src/time.ts`, request fingerprints in `apps/api/src/digest.ts`, and the share request,
  conflict, link and list helpers. Repeated code is now 0.1% of the source.
- [x] Share the frame of the Mac's wide Settings pages: `apps/mobile/src/features/settings/desk-page.tsx`.
- [x] Delete modules nothing imports. Kept: `calendar/week-handoff.ts` and the connectors package's
  `claude-subscription-host.ts`, which planned work connects.
- [ ] Break the remaining import cycles. Most only share types. The ones that load code are in Finance
  (duplicate accounts; text answers and review actions), two web components and Mail's reply card.

## 3. The API by area

- [x] Move routes, jobs and emails out of `app.ts`, from 3,043 lines to 1,739. All 161 routes keep their
  paths and guards.
- [x] Split the database schema by domain under `packages/database/src/schema/`. The generated schema is
  byte for byte the same.
- [x] Give each area of `apps/api/src` its own folder instead of 437 files side by side.
- [x] Split the 12,018-line Finance service into 22 parts under `apps/api/src/finance/service/`. Each part
  names what it needs in its signature, and the service exposes the same methods.
- [ ] Split the next largest the same way: `connectors/service.ts` (5,075 lines),
  `finance/action-service.ts` (4,550), `openapi.ts` (4,281) and `mail/service.ts` (3,966).

## 4. Performance

- [x] Index the 13 references that Mail sync and merchant merges check on every delete (migration 0297).
  In a test database with 58,000 threads, deleting 500 went from 2.23 seconds to 0.09.
- [ ] Watch Finance's background work, which makes many small database calls in loops. None was
  confirmed in a request a person waits on.

## Evidence

- [PR 833](https://github.com/coopersully/personal-os/pull/833), section 1: every unit test shard,
  the four browser acceptance shards and the coverage gate passed on `889350e5`. The desktop build
  passed on `46dc184c`. Merged December 26.
- [PR 834](https://github.com/coopersully/personal-os/pull/834), sections 2 to 4: lint, types and the API, Finance and database
  tests before it opened. The Finance service exposes the same methods before and after its split.
