# Brand kit

[PR #504 — Brand kit](https://github.com/coopersully/personal-os/pull/504) targets main. This checklist tracks the assignment in Markdown.

## Scope and acceptance

- [x] Reconcile main. Preserve the [Today verdict](../product/master-design.md#today-briefing-contract-decided-december-7-2026), rituals, shared project names and assignees.
- [x] Separate the [brand kit](../design/brand-kit.md) and [cohesion decisions](../design/plans/design-cohesion-audit.md) from Expo feedback. Keep the [feedback contract](../design/feedback.md) and verify pending completion, failure and revision-aware Undo. Leave the shared helper to [PR #494 — Expo action feedback](https://github.com/coopersully/personal-os/pull/494).
- [x] Follow system light and dark on web and native, including changes while open. Remove the picker and its search results, recover old links and retain Profile autosave failure and recovery coverage.
- [x] Verify neutral primary actions, shared text and segments, system digits, meaningful badges, empty copy, named sheet dismissal and reduced disclosure motion.
- [x] Run focused checks for Settings, Today, shared Tasks, Mail, Reviews, Finance and Calendar. Check changed-file formatting and lint.
- [ ] Complete type checks, builds and browser execution under shared admission or hosted CI.
- [x] Inspect the published head, base, scope and checks. Record blockers and residual risks before handoff.

## Dependencies and exclusions

Keep existing stored preferences untouched. Schema cleanup, transaction and goal soft delete, full workspace typography and skeleton adoption, discard dialogs, boot screen and font migration require independent work. Task animation, swipe haptics, sound and device testing belong with Expo feedback. The brand change must not suppress a pending toast without equivalent row feedback.

## Evidence

- Merged main `409f1dad` into the original head `9de540cd`. No Today files or shared policy changes remain relative to main.
- The audit delayed a single selection and observed an enabled Complete button without loading feedback. The regression now verifies one request, disabled controls, a Sonner loading message, no inline outcome and ten-second Undo. The row retains ordinary loading until equivalent animated feedback is available.
- The system preference now drives both renderers. The old Appearance destination falls back to Profile on web and Settings on native. Keep desktop wallpaper controls independent. Reduced motion defaults to on until the initial read resolves and later system events take priority.
- Focused Vitest runs passed 260/260 and 10/10 selected tests (541 filtered out in the second run). The second run repeats two Tasks cases. React emitted act warnings in the web harness. Commands from the repository root follow.

```sh
node_modules/.bin/vitest run --maxWorkers=1 --testTimeout=30000 apps/mobile/src/features/{briefing/today,settings/navigation,tasks/task-row,tasks/workspace,mail/swipe-conversation,mail/mail-navigation,decisions/finance-decisions,shell/browser-shell,calendar/event-screens}.test.tsx apps/mobile/src/theme.test.ts apps/web/src/features/{settings/settings-search,reviews/page,reviews/flow}.test.tsx
node_modules/.bin/vitest run --maxWorkers=1 --testTimeout=30000 apps/mobile/src/components/dashboard-ui.test.tsx apps/mobile/src/features/{mail/mail,finances/budget-plan,tasks/workspace}.test.tsx apps/web/src/app.test.tsx -t 'live reduced motion|names the close|tells an empty inbox|links the Budget tab|retains the shared project|keeps one selected task|follows the system appearance|Settings as a neutral|returns from Settings through|Pinterest wallpaper desktop-only'
```

- Profile failure and retry passed. The adjacent blur case missed its first editor lookup twice on a cold start. With a five-second editor mount wait, both passed (2/2 selected, 266 filtered out). The interaction and request-count assertions remain in place.
- Changed-file Biome check exited 0 on 46 TypeScript files with 27 warnings and five informational diagnostics. Frontend theme, theme token and icon contracts each exited 0. Git whitespace checks passed.
- The browser command with `--list` discovered 16 desktop and mobile cases. It did not execute them.

```sh
node_modules/.bin/vitest run --maxWorkers=1 --testTimeout=30000 apps/web/src/app.test.tsx -t 'retains a failed name edit|profile inline fields save on blur'
git diff --name-only --diff-filter=AM origin/main -- '*.tsx' '*.ts' | xargs node_modules/.bin/biome check --max-diagnostics=80
node scripts/check-frontend-theme-contract.mjs
node scripts/check-theme-token-contract.mjs
node scripts/check-icon-contract.mjs
git diff --check origin/main...HEAD
PERSONAL_OS_E2E_WEB_PORT=25504 PERSONAL_OS_E2E_API_PORT=26504 node_modules/.bin/playwright test --workers=1 --timeout=120000 e2e/{mobile-navigation-refresh,desktop-settings,product}.spec.ts -g 'Today and Settings navigation|retired appearance links|feedback keeps corrections|a person and an agent share' --list
```

## Publication and remaining checks

- Refined the existing open [PR #504 — Brand kit](https://github.com/coopersully/personal-os/pull/504). Verified main as base and 51 changed paths matching the local diff at the first publication. The follow-up Profile coverage is in `8973c3db` and its parent. No duplicate PR or changes to review state. Hosted source checks were queued at publication.
- [ ] Shared runner admission returned 75 across repeated attempts. No local type, production build or real browser result. Once admitted, run the following on a clean candidate. The Playwright setup builds web and starts its own database. Check device contrast, Dynamic Type and Reduce Motion separately.
- [ ] Review current hosted checks, full verification and independent acceptance before manual merge. `bash .codex/scripts/check-pr-body.sh` with the Markdown Work map exited 1 because the task row requires a direct Linear issue. The assignment requires Markdown. Leave the gate intact and resolve the policy conflict before merge.

```sh
for project in apps/mobile apps/web e2e; do
  python3 .codex/scripts/verification-runner.py -- node_modules/.bin/tsc --noEmit -p "$project/tsconfig.json" || exit $?
done
python3 .codex/scripts/verification-runner.py -- env PERSONAL_OS_E2E_WEB_PORT=25504 PERSONAL_OS_E2E_API_PORT=26504 node_modules/.bin/playwright test --workers=1 --timeout=120000 e2e/{mobile-navigation-refresh,desktop-settings,product}.spec.ts -g 'Today and Settings navigation|retired appearance links|feedback keeps corrections|a person and an agent share'
python3 .codex/scripts/verification-runner.py -- bash -c 'cd apps/mobile && EXPO_OFFLINE=1 node scripts/export-app.mjs --platform ios --platform web --max-workers 1'
```

## December 12 follow-up

- [x] Fix the iOS Mail swipe foreground. The new “Screen out” tests initially found white text in both themes. On the dark destructive fill this measured 2.39:1. The icon and label now use the same canvas color, the reverse of the tested destructive-on-canvas pair. Contrast is 7.42:1 in dark mode and 5.72:1 in light mode. “Let in” keeps the primary pair. Gesture behavior is unchanged.
- [x] Verify the light fallback when native appearance is unknown, both old Appearance link formats, absence from native search, control behavior and reduced motion. The seven-file run passed 84/84 after the change. The earlier focused run on `9b06508f` passed 9/9 selected tests with 304 filtered out. Neither run verifies a physical display.
- [x] Inspect hosted evidence on `9b06508f`. [Node build](https://github.com/coopersully/personal-os/actions/runs/48999931747/job/150761549040) passed type checking and build. [Desktop](https://github.com/coopersully/personal-os/actions/runs/48999931747/job/150779774034) and [mobile Chromium](https://github.com/coopersully/personal-os/actions/runs/48999931747/job/150779774007) each passed the three Settings widths, system theme and Profile recovery cases. These results predate the swipe correction.

### Failure evidence for the respective owners

- [ ] [PR #494 — Expo feedback](https://github.com/coopersully/personal-os/pull/494) owns the Today notices. [Node shard 1](https://github.com/coopersully/personal-os/actions/runs/48999931747/job/150761549165) passed 2,012 of 2,013 tests. The sole failure was the last-call assertion at `apps/mobile/src/features/briefing/live-data.test.tsx:642`. The hook and test match main `409f1dad`, where [the same shard passed](https://github.com/coopersully/personal-os/actions/runs/48904031394/job/150412212828). The assertion passed locally before the background effect settled. To reproduce, use the existing “reports a Retry whose reread fails” case. After the rejected Mail reread, wait for the cached-glance effect and inspect `h.toast.error.mock.calls` before asserting a single error. A temporary probe observed “Couldn’t check Mail” (`toast-1`) followed by “Today couldn’t refresh.” (`today-glance-owner`). The single-call assertion failed with two calls. The explicit retry and background effect in `live-data.ts:144–158,207–217` both report the same failed read. Keep genuine background errors and pull-to-refresh behavior covered. No shared toast changes in this PR.
- [ ] [Desktop shard 2](https://github.com/coopersully/personal-os/actions/runs/48999931747/job/150779774030) failed before Settings in unrelated flows. The first Finance trace showed successful login and daily brief, a weather 503 and the reconnect dialog instead of the expected “up next” heading. The same weather response appeared in all 15 failure traces. This points to weather isolation or recovery handling, separate from the picker changes. No provider or fixture changes here.
- [ ] Verify the new head in CI. [PR #575 — Markdown tracking](https://github.com/coopersully/personal-os/pull/575) owns the metadata dependency.

```sh
node_modules/.bin/vitest run --maxWorkers=1 --testTimeout=30000 apps/mobile/src/features/briefing/live-data.test.tsx apps/mobile/src/theme.test.ts apps/mobile/src/components/dashboard-ui.test.tsx apps/mobile/src/features/shell/browser-shell.test.tsx apps/web/src/app.test.tsx -t 'reports a Retry whose reread fails|background failure with one retryable|pulls without loading|system light or dark|system appearance|system theme, not a stored|retains a failed name edit|live reduced motion|names the close'
node_modules/.bin/vitest run --maxWorkers=1 --testTimeout=30000 apps/mobile/src/features/mail/swipe-conversation.test.tsx apps/mobile/src/navigation/destinations.test.ts apps/mobile/src/features/settings/navigation.test.tsx apps/mobile/src/theme.test.ts apps/mobile/src/components/{native-controls,dashboard-ui}.test.tsx packages/design-tokens/src/tokens.test.ts
```
