# Expo web asset sync

[PR #426 — Expo web](https://github.com/coopersully/personal-os/pull/426) · Markdown task record

- [x] Compare the draft with main. The bridge landed through [PR #427 — Workspace manager and Today](https://github.com/coopersully/personal-os/pull/427). The reconciled tree at `1f2f2f92` equals `409f1dad`. Keep the [current routing and export contracts](../engineering/expo-web-migration.md) and Vite release boundary.
- [x] Check overlap. [PR #555 — Docs hub](https://github.com/coopersully/personal-os/pull/555) excludes a sitemap. It does not remove obsolete output.
- [x] Reproduce a deleted asset surviving a second sync.
- [x] Remove stale generated files and directories while preserving the Expo document. Exercise rename, exclusions, failures and repeated sync.
- [x] Verify the script, build inputs and host checks. Review the staged diff and document limits.
- [x] Prepare the existing draft for refinement. Use the Markdown task link in the Work map.

## Verification

- `node --test --test-name-pattern=resync apps/mobile/web-host/web-host.test.mjs` failed on the previous copy loop with both the old file and directory present. It passed after cleanup.
- `node --test --test-concurrency=1 apps/mobile/web-host/*.test.mjs` passed 25 tests, zero skipped, including missing input and redirected output.
- `node_modules/.bin/biome check apps/mobile/scripts/sync-web-public.mjs apps/mobile/web-host/web-host.test.mjs` passed both files.
- `node_modules/.bin/tsc --noEmit --allowJs --checkJs --skipLibCheck --types node --module nodenext --target es2023 apps/mobile/scripts/sync-web-public.mjs` passed after typing the font tuples.
- `GOMAXPROCS=1 node apps/mobile/scripts/sync-web-public.mjs` ran twice with installed workspace dependencies. Both built the preview and synced 15 entries. `cmp apps/{web,mobile}/public/previews/tasks/screen.js` and `git diff --exit-code apps/mobile/public/index.html` passed. Both font directories contained files.

## Remaining acceptance

- [ ] Resolve the metadata blocker before merge. `bash .codex/scripts/check-pr-body.sh` with the proposed body in `PR_BODY` exited 1 because it requires a Linear task. This assignment explicitly uses Markdown instead. No gate changes.
- [ ] Review [draft checks](https://github.com/coopersully/personal-os/pull/426/checks) and obtain full frozen-candidate verification before merge. Full lint, platform builds, signed-in browser navigation, native bundle inspection and `pnpm verify` remain unverified here.

Only `apps/mobile/public/index.html` is authored in the destination. All other output there is generated. Sync runs before Metro or export. A copy failure stops the command and can leave partial output until the next successful run. Production cutover and route migration remain outside this change.
