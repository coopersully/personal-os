# React and React DOM update

- [x] Review [PR #145 — React update](https://github.com/coopersully/personal-os/pull/145) and [PR #187 — React DOM update](https://github.com/coopersully/personal-os/pull/187). Both are open with failed checks. Neither has a substantive review.
- [x] Reconcile with main and keep the retired UI package removed.
- [x] Pair runtime, renderer and declarations in root and web. Keep Expo's existing graph.
- [x] Check both incompatible predecessor combinations and add regression coverage for client startup, server rendering and native parity.
- [ ] Verify frozen installation, dependency scope, formatting, lint, types, production output and browser startup.
- [ ] Review the diff, publish one replacement draft, link it here and inspect CI.
- [ ] Obtain complete candidate verification and resolve any outstanding checks before merge.

[Migration contract](../engineering/expo-web-migration.md) and [route inventory H-7](../engineering/expo-route-inventory.md) retain Vite on React 19.2 and Expo on 19.3 until cutover. The renderer-only proposal would cross that boundary. Keep 19.3 alignment dependent on cutover.

Markdown tracks this assignment. The current Work map validator requires an issue link and may block merge.

## Evidence

- Isolated client imports rejected React 19.2.8 with React DOM 19.2.7 and React 19.2.7 with React DOM 19.3.0. Both raised the React version mismatch error.
- Exact pins keep Vite and test consumers on 19.2.8 with React declarations 19.2.18 and DOM declarations 19.2.7. Caret ranges selected 19.3.0 during regeneration. The root needs DOM declarations for the new test.
- `pnpm install --offline --frozen-lockfile --ignore-scripts --child-concurrency=1` passed. Comparing parsed lockfiles against main showed only root and web importer changes, four new React-related resolutions and no changed common snapshots. Mobile stayed on 19.3.0. Existing Vite and TypeScript peer warnings remain.
- Changed-file Biome passed. `node --test apps/mobile/web-host/web-host.test.mjs` passed 10/10. The first focused run passed all four new cases but the Expo host import exceeded five seconds. Repeat on the final graph before acceptance.
