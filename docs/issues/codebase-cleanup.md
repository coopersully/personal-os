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

- [ ] Merge functions that exist in several files into the module that owns them.
- [ ] Share the Settings and Finances screens' repeated components.
- [ ] Delete modules nothing imports. Keep the ones the master plan is waiting to connect.
- [ ] Break the remaining import cycles.

## 3. The API by area

- [ ] Move routes, jobs and emails out of `app.ts`.
- [ ] Split the database schema by domain.
- [ ] Give each area of `apps/api/src` its own folder instead of 437 files side by side.
- [ ] Start splitting `finance-service.ts` (12,018 lines).

## 4. Performance

- [ ] Add the missing foreign-key indexes on the large Mail and Finances tables.

## Evidence

- [PR 833](https://github.com/coopersully/personal-os/pull/833), section 1: every unit test shard,
  the four browser acceptance shards and the coverage gate passed on `889350e5`. GitHub had no Mac free
  for the desktop build in that run.
