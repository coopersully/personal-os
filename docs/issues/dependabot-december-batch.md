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
- [x] Remaining #589 updates, in the follow-up batch below, except the React Native 0.89 group.

## Follow-up batch: rest of #589 and #590

Branch `claude/project-thread-mife77-deps2`. Supersedes
[#589](https://github.com/coopersully/personal-os/pull/589) and
[#590](https://github.com/coopersully/personal-os/pull/590).

- [x] Apply every remaining #589 update (React 19.3.1, Base UI, Radix, Vite 8.4, Biome 2.6,
  TanStack Query 5.108, Sonner 2.0.8, reicon 1.2.7, Expo 58.1, testing-library and related) and
  jsdom 31 from #590. Regenerate the lockfile with `pnpm install` and `pnpm dedupe`; dedupe removes
  117 stale duplicates, including the `mdast-util-from-markdown` 2.0.3 copy behind the mobile type
  error.
- [x] Hold back `react-native` 0.89, `react-native-reanimated` 4.8, `react-native-worklets` 0.14,
  `react-native-gesture-handler` 3.5 and `react-native-svg` 15.16.2. Expo SDK 58.1's
  `bundledNativeModules.json` pins React Native 0.88, Reanimated 4.7.1, Worklets 0.13 and Gesture
  Handler 3.3; they need the next SDK and an iOS build. `@expo/ui` moves to 58.2, the SDK's pin, which
  Expo Router 58.1.1 requires as a peer.
- [x] Biome 2.6: migrate the schema; keep Markdown and YAML formatting off (2.6 newly formats them,
  which would rewrite 266 documents); configure `noReactNativeRawText` with the mobile text
  components and turn it off for DOM code (web, docs, `.web.tsx` and tests); allow test-local
  components for `noComponentHookFactories`; justify `lazyPage`'s module-scope factory; apply the
  new formatter output.
- [x] TanStack Query 5.108 and Radix types under `exactOptionalPropertyTypes`: type
  `setQueryData` explicitly, pass empty mutate options instead of `undefined`, and forward
  `modal` to the drawer only when set.
- [x] Web bundle: Rolldown 1.4 (Vite 8.4) folds every chunk the app entry shares with lazy pages
  into the entry, making a 2.21 MB file the 2 MiB Workbox precache refuses. Set
  `experimental.chunkOptimization.avoidRedundantChunkLoads: false` to keep the Vite 8.2 chunk
  graph (entry 601 kB); the precache limit stays.
- [x] jsdom 31: live computed styles make Radix and vaul wait for an `animationend` jsdom never
  fires, so the test setup declares no animations; its native pointer capture throws for
  synthetic pointers, so the inert stubs stay. Name markup gets explicit spaces between label
  spans (Tasks create menu, settings search, global search, finance setup, review buttons,
  research pager, pet overlay headings).
- [x] Sonner 2.0.8 replays active toasts to a new Toaster, so tests dismiss toasts between cases.
- [x] reicon 1.2.7 emits SVG markup with whitespace text; tests compare trimmed text.
- [x] Workspace switcher: showing the rail no longer races the menu's focus restoration.

### Follow-up acceptance

- [x] `pnpm install --frozen-lockfile`, `pnpm audit --prod`, `pnpm lint`, `pnpm typecheck`.
- [x] Web unit tests: 3,772 passed. Mobile unit tests: 3,385 passed. Shared packages and scripts:
  1,839 passed.
- [x] Web production build: entry 601.54 kB, 144 precache entries.
- [ ] iOS native build with Expo 58.1 before merge.
- [ ] Hosted CI and frozen-candidate verification before merge.

## Left for a separate migration

- [ ] React Native 0.89 with the next Expo SDK (held back above).

## Acceptance

- [x] `pnpm install --frozen-lockfile` and `pnpm audit --prod` pass.
- [x] `pnpm lint` and `pnpm typecheck` pass.
- [x] API and MCP production builds and the mobile export pass.
- [x] Focused unit and PostgreSQL integration tests for the API, MCP, connectors, database, domain
  and mobile Mail: 6,951 of 6,954 passed. The disconnect ledger test times out at 5 s on main too in
  the same sandbox; the two `app.integration` cases passed when rerun with one worker.
- [ ] Hosted CI and frozen-candidate verification before merge.

## Main regression after the merge (Dec 18, PR 645)

Main CI on 2b863693 failed two browser acceptance specs on both viewports:

- `account-recovery.spec.ts`: reicon-react 1.2.7 ships icon markup with indentation whitespace, which
  becomes text content next to every icon, so `getByText(/^\d+-day streak$/)` no longer matched the
  streak badge. reicon-react is pinned to 1.2.0 until upstream trims its markup.
- `desktop-settings.spec.ts` floating chat: the pane animates into its corner for 190 ms after a drag,
  and the spec measured it on the first frame. It now polls until the position settles. The send
  button measurement polls the same way.
- [x] Both specs pass locally on desktop and mobile Chromium, twice each.
- [ ] Full browser acceptance green on the PR (`ci:full`) and on main after merge.
- Node tests shard 3 failed twice under load, on different tests: `ritual-settings.views.test.tsx` on
  main and `account-setup.test.tsx` on PR 645. Both asserted a side effect (a toast, a sessionStorage
  write) in the same tick the UI appeared. Each now waits for it with `waitFor`; the expected values
  are unchanged.
- The Expo web release (`expo-export` renderer) rendered a blank page: sonner-native 0.28.0's
  `getSwipeOffset` worklet captures `elasticResistance` before it is defined, so the bundle throws
  `Cannot access '_' before initialization` on load. Main never reached this step because the first
  browser batch failed first. PR 648 fixed it on main with a pnpm patch for sonner-native 0.28.0, so
  PR 645 keeps 0.28 rather than pinning 0.27.
- After #647 moved the macOS desktop jobs to the Expo renderer, the Expo export ran out of Node's
  default heap (`Reached heap limit`) in `tauri build`, on both `Desktop (macos-15)` and the Intel
  package job. `rendererEnvironment` in `apps/desktop/scripts/expo-renderer.mjs` now adds
  `--max-old-space-size=4096` unless a heap size is already set, covering CI, local and release
  builds. Local `expo-renderer.mjs build` succeeds and its unit test covers the merge.
