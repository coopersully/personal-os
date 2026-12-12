# React and React DOM update

- [x] Review [PR #145 — React update](https://github.com/coopersully/personal-os/pull/145) and [PR #187 — React DOM update](https://github.com/coopersully/personal-os/pull/187). Both are open with failed checks. Neither has a substantive review.
- [x] Reconcile with main and keep the retired UI package removed.
- [x] Pair runtime, renderer and declarations in root and web. Keep Expo's existing graph.
- [x] Check both incompatible predecessor combinations and add regression coverage for client startup, server rendering and native parity.
- [x] Verify frozen installation, lockfile scope, changed-file formatting and lint, and focused type and browser checks.
- [ ] Run full lint, web and mobile type checks, Vite production build, full browser startup and iOS export under shared admission.
- [x] Review the diff and inspect CI on [PR #565 — Pair React and React DOM 19.2.8 for web and tests](https://github.com/coopersully/personal-os/pull/565).
- [ ] Obtain complete candidate verification and resolve any outstanding checks before merge.

[Migration contract](../engineering/expo-web-migration.md) and [route inventory H-7](../engineering/expo-route-inventory.md) retain Vite on React 19.2 and Expo on 19.3 until cutover. The renderer-only proposal would cross that boundary. Keep 19.3 alignment dependent on cutover.

Markdown tracks this assignment. The current Work map validator requires an issue link and may block merge.

## Evidence

- Isolated client imports rejected React 19.2.8 with React DOM 19.2.7 and React 19.2.7 with React DOM 19.3.0. Both raised the React version mismatch error.
- Exact pins keep Vite and test consumers on 19.2.8 with React declarations 19.2.18 and DOM declarations 19.2.7. Caret ranges selected 19.3.0 during regeneration. The root needs DOM declarations for the new test.
- `pnpm install --offline --frozen-lockfile --ignore-scripts --child-concurrency=1` passed. Comparing parsed lockfiles against main showed only root and web importer changes, four new React-related resolutions and no changed common snapshots. Mobile stayed on 19.3.0. Existing Vite and TypeScript peer warnings remain.
- Changed-file Biome passed. `node --test apps/mobile/web-host/web-host.test.mjs` passed 10/10. The first focused run passed all four new cases but the Expo host import exceeded five seconds. The final graph passed with the repository CI timeout.

## Publication review

- AC-02, CS-13 and CS-14. The new tests load real client modules and server-render a hook in root, web and mobile. They also compare root and web React identity. No application code or provider behavior changed.
- AC-04 and CS-18. `CI=1 node node_modules/vitest/vitest.mjs run .codex/scripts/react-renderers.test.ts apps/web/src/app-entry.test.tsx apps/web/src/expo-host.test.tsx apps/web/src/features/public-site/landing.test.tsx --maxWorkers=1 --minWorkers=1` passed 11/11. The existing app-entry test still emitted an act warning. `node node_modules/typescript/bin/tsc --noEmit --skipLibCheck --module nodenext --target es2022 --strict .codex/scripts/react-renderers.test.ts` passed.
- Chromium mounted the landing AskDemo component with each production runtime pair. Keep and Undo worked without page exceptions. Both installed React Native Fabric variants contain the mobile React version 19.3.0. This leaves full bundle startup, device behavior and release output unverified.
- The shared verifier repeatedly returned 75 before starting the larger checks. Retry the outstanding checklist when capacity frees up. Initial draft classification and GitGuardian passed. Other jobs were pending or skipped. Full verification and independent review remain outstanding.
- AC-01. The local PR body check rejected the Markdown task URL because it accepts only Linear issue links. Keep the draft blocked until the tracking requirement is reconciled. No shared gates were changed.
