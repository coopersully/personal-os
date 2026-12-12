# React DOM compatibility

- [x] Check [PR #187 — React DOM](https://github.com/coopersully/personal-os/pull/187), [PR #145 — React and types](https://github.com/coopersully/personal-os/pull/145), their discussion, checks and current main.
- [x] Reproduce the web mismatch and compare matched versions in development and production.
- [x] Prove existing client and static document tests detect the failure.
- [x] Check for duplicate regression coverage and assign publication to the combined update owner.
- [x] Validate the final web declarations, client interaction and static output in isolation.
- [ ] Combined owner to verify the full workspace, browser build and CI before merge.

## Decision

Keep this report local. [PR #565 — Pair React and React DOM for web and tests](https://github.com/coopersully/personal-os/pull/565) is the combined replacement and added workspace-level renderer tests in `.codex/scripts/react-renderers.test.ts`. The [migration contract](../engineering/expo-web-migration.md#L646) and [route inventory H-7](../engineering/expo-route-inventory.md#L236) retain Vite on 19.2 and Expo on 19.3 pending cutover. No standalone update or duplicate test PR is warranted.

## Evidence

- Main `409f1dad` and the original DOM head `91043add` remain parents of the deliberately failing local merge `db242799`. The integrated change affects only the web manifest and lockfile. Its web importer pairs React 19.2.7 with React DOM 19.3.0 and React types 19.2.17 with DOM types 19.3.0. Both DOM peers require ^19.3.0. A frozen lockfile check alone passed.
- Isolated Node 22.23.3 probes used each renderer in separate development and production processes. The client mounted a stateful button in jsdom, clicked it, checked the increment and unmounted. The server rendered its initial static markup. Matched 19.2.7, 19.2.8 and 19.3.0 passed 12/12. All four mixed 19.2.7/19.3.0 imports exited 1 with a version mismatch, including production client error #527.
- Vitest with one worker against web source with the mixed pair failed both `apps/web/src/app-entry.test.tsx` and `apps/web/src/features/public-site/document.test.tsx` as expected. The first failed at client mount, the second at server import.
- Initial combined candidate `fefe0df6` passed 19/19 web tests in five files and generated eight public documents. The owner subsequently pinned DOM declarations to 19.2.7 in root and web.

## Combined replacement verification

Verified draft [PR #565 — Pair React and React DOM for web and tests](https://github.com/coopersully/personal-os/pull/565) targets main at head `141491b8e6db6a269faa56d8fcd0a1a4296d2383`. Its five files cover the root and web manifests, lockfile, renderer tests and owner checklist. These results apply to that head.

- Isolated root and web dependency closure from the candidate, with frozen installation and lifecycle scripts disabled, passed using pnpm 11.1.2. The first minimal offline fixture lacked the 19.2.8 tarballs. Frozen installation fetched them against the candidate integrity hashes.
- `pnpm exec vitest run --maxWorkers=1 --minWorkers=1` targeting web app-entry and public-site document, assets, landing and landing-entry passed 19/19 across five files. Both entry tests emitted nonfatal React act warnings.
- `pnpm --filter @personal-os/web exec tsx --tsconfig tsconfig.json scripts/generate-public-documents.tsx` exited 0 and rendered eight documents.
- Strict no-emit TypeScript fixture using state, createRoot, static markup and unmount exited 0 with React types 19.2.18 and DOM types 19.2.7. Biome checked the renderer test and both manifests with no fixes after including the repository ignore file in the fixture.
- Offline Chromium 149.0.7827.55 loaded a minified production-mode esbuild fixture resolving both web packages to 19.2.8. Mount, click, count update and unmount passed with zero page errors.

## Limits and handoff

Both predecessor PRs remain open with failed Work map and Node quality checks. The combined draft had pending CI, skipped browser acceptance and no reported failures at inspection. Markdown tracking may still encounter a tracker-only metadata gate. The combined owner retains full application build, workspace typecheck, Expo, browser acceptance and final CI responsibility. The isolated browser result covers only the renderer. Do not publish this local branch, which retains the failing audit merge for comparison.
