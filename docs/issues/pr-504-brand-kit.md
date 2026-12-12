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
