# Active cards

[PR #345 — Active cards](https://github.com/coopersully/personal-os/pull/345) targets main. This checklist tracks this assignment in Markdown.

- [x] Reconcile the PR with main, keeping the current native identity, ritual and Finance contracts.
- [x] Prove fresh, main and published preview upgrades preserve flags, defaults and Finance data. Reject unknown history. Check journal, schema and release packaging.
- [x] Apply existing shared Project permissions to creation, edits, reassignment, revocation and delivery. Exercise two accounts.
- [x] Verify in source and fixtures the settings persistence, item overrides, ritual replay, grouping, audio, fallback, return and acknowledged completion. Keep Focus disabled.
- [x] Review the integrated diff, test errors, run focused checks and record limits.
- [x] Publish in place, check ancestry, state and checks, and record outstanding release gates.

Sources include [desktop behavior](../design/pages/desktop-background.md), [settings](../design/pages/settings.md), [master design](../product/master-design.md) and [migration policy](../engineering/database-migrations.md). Recheck migration ordering against main before integration. Database and API must precede desktop rollout.

## Preview upgrades and release order

1. Fetch full Git history for the immutable [card preview](https://github.com/coopersully/personal-os/tree/b8a060eb530081b320ece1d8a70778a13b7dec86/packages/database/migrations) and [archive](https://github.com/coopersully/personal-os/tree/f567b7b378a5c3d3d2080fd06ab3b379e5ac54d8/packages/database/migrations). Fresh databases and current main use only normal migrations.
2. For an old card preview, stop writers and rehearse on an isolated PostgreSQL 17 restore with a verified backup. Set `ACTIVE_CARD_PREVIEW_DATABASE_URL` only for the restored copy. Run `pnpm exec tsx packages/database/scripts/finish-active-card-preview.ts` from the checkout. It validates the projected complete ledger before appending missing archived SQL under the migration lock. Unknown or partial histories outside the supported sequences must stop for investigation. Never edit receipts.
3. Apply normal migrations on that copy twice. Compare item flags, independent and legacy defaults, revisions, Finance branding and original ledger rows. Keep the original intact until comparison and recovery checks pass. A preview with extra receipts cannot roll back to a binary that rejects them. Retain the original snapshot and matching preview binary for recovery.
4. The original branch used 0187 and 0188, which main assigned to the Today briefing and payroll review. In the integration stack the unchanged SQL is renumbered to 0231 and 0232 (journal entries 41–42, snapshots 0041–0042, shifted after waitlist 0224 took entry 38) after main through 0228 and the stacked 0220–0224, 0229 and 0230. Apply 0231 and 0232 together before API and desktop release. If another branch lands first, reconcile the shared journal, SQL and snapshot chain against the new base before merging. Preserve published identities and re-run all ledger cases. Never assume another branch’s 0187 is interchangeable.
5. Confirm the API supports recipient-filtered fallback reads before updating desktop clients. [Shared Project permissions](../specs/friends-and-shared-projects.md) allow editing the item. Only its assignee receives shared due alerts. Reassignment and revocation take effect on refresh. A disconnected device may still hold a previously scheduled notification.

## Evidence

Checks ran on the integrated tree, with the original audit evidence retained for unchanged surfaces. No production service or account was used.

- `vitest run --maxWorkers=1 --minWorkers=1` on the preview and baseline migration suites passed 4 and 5 tests. A first fixture run failed because archived SQL uses transaction-local table locks. Transactional replay then passed for initial flags, settings-first, main-first and complete preview histories. Tampered history failed before writes. Fresh concurrent startup, complete and reconciled archive adoption, repeat startup and incomplete-history rejection passed.
- The same single-worker command on API active-reminder migration, defaults, service and sharing integration files passed 3, 6, 4 and 12 tests. The ritual service filter `inherits Reminder default` passed 2 cases, with 30 unrelated cases skipped. Total PostgreSQL coverage was 36 passing tests. The shared-member creation counterexample, reassignment, revoked access, fallback reads and unchanged Finance material are covered.
- Focused Vitest checks passed 166 tests across 11 files plus 20 across four more for schema, routes, API client, Finance, settings, task and reminder dialogs, bridge, storage and ledger. Two MCP discovery checks passed. The Tasks editor case initially timed out before the fixture loaded. Its unchanged assertions passed with the repository’s CI DOM wait.
- `node apps/web/scripts/check-active-cards.cjs` passed 16 browser interactions. `node --test apps/desktop/scripts/automatic-release.integration.test.mjs` passed one local Git release fixture. Python macOS script discovery passed seven tests.
- Database TypeScript and native Swift source type checks passed. Swift concurrency warnings remain. Rust formatting, imports, icon and brand contracts and `git diff --check` passed. Biome checked 80 authoring files with zero errors, 138 warnings and 10 informational diagnostics. The generated snapshots follow the 0018 snapshot and journal indices 19 and 20.
- The shared verification runner returned 75 for contention. No full verification claim. The Markdown Work map fails the repository’s Linear-only task validator by design. Preserve the exception without changing shared policy.

## Remaining acceptance

- [ ] Confirm hosted verification, full production build and service-worker sample, native Swift/Rust tests, browser and mobile acceptance, independent review and branch protections. Resolve metadata and security checks before merge. The refreshed GitGuardian check passed on the initial publication. Recheck all gates on the final head.
- [ ] Repeat the migration-order check at integration. Rehearse against actual preview copies if any exist.
- [ ] Certify authenticated settings save, creation, away fallback, return and acknowledged completion on installed macOS, including sleep, multiple displays and the minimum supported OS. Focus waiting stays disabled pending eligibility and signed capability evidence.

## Publication

[PR #345 — Active cards](https://github.com/coopersully/personal-os/pull/345) was updated in place by fast-forward from `b8a060eb` to [the integrated candidate](https://github.com/coopersully/personal-os/commit/d913a30cc9ab7ef8494046df61c72ea117a851c6). GitHub confirmed an open, non-draft PR to main without conflicts. All 182 published paths matched the local comparison. GitGuardian passed and 14 checks were queued at that inspection. This checklist-only follow-up records the result. Check the current head before acceptance.

## December 12 build repair

The [Node build](https://github.com/coopersully/personal-os/actions/runs/49001843338/job/150770641261) and [Web release candidate](https://github.com/coopersully/personal-os/actions/runs/49001843338/job/150770641257) failed independently on `8c28099b` against main `409f1dad`. The Task schema now returns a resolved boolean. Client feature and mobile fixtures omitted it. The Expo release rejected all 12 sound-pack files and lacked the iframe document emitted only by Vite. The six Node test shards, lint, repository contracts and both desktop jobs passed on that head.

- [x] Resolve the client and mobile Task fixtures without weakening the contract. Mobile preview creation keeps explicit overrides and defaults an omitted flag to false.
- [x] Ship the same public preview HTML through Vite and Expo. Require all 13 files in the release manifest, serve WAV with the correct MIME type and reject unknown files.
- [x] Recheck preview database upgrades and shared assignment delivery without changing the sharing rules.

Both failures came from this branch. The Node job stopped at TS2719 in the client fixture. The Web job reached export validation and failed on unowned files. Neither log showed a shared compiler error or an infrastructure failure.

Local repair checks passed against main `409f1dad`.

- `tsc -p packages/client-features --noEmit` and `tsc -p apps/mobile --noEmit` passed. Package-local `pnpm run typecheck` passed in mobile, web and API. Biome checked eight changed TypeScript files with no diagnostics.
- Single-worker Vitest passed 130 tests across client task queries, mobile task workspace, browser preview and static output. The PostgreSQL preview and sharing suites passed 16 tests, including all four preview histories with preserved data and receipts, assignee delivery and exclusion of other accounts.
- `node apps/web/scripts/check-active-cards.cjs` passed 16 Chromium interactions including sound loading and decoding. With a fixture shell, the real public sync, export, PWA and manifest steps passed. The local nginx check covered 112 files and 52 routes including 10 WAV files served as `audio/wav`. Chromium received the iframe readiness signal and displayed cards after the Expo worker took control.

- [ ] Confirm both hosted builds and downstream acceptance on the updated head. The fixture shell omits a full Metro build. The separate [PR #575 — Markdown tracking](https://github.com/coopersully/personal-os/pull/575) owns the metadata gate.
