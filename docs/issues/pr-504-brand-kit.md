# Brand kit

[PR #504 — Brand kit](https://github.com/coopersully/personal-os/pull/504) targets main. This checklist tracks the assignment in Markdown.

## Scope and acceptance

- [x] Reconcile main. Preserve the [Today verdict](../product/master-design.md#today-briefing-contract-decided-december-7-2026), rituals, shared project names and assignees.
- [x] Separate the [brand kit](../design/brand-kit.md) and [cohesion decisions](../design/plans/design-cohesion-audit.md) from Expo feedback. Keep the [feedback contract](../design/feedback.md) and verify pending completion, failure and revision-aware Undo. Leave the shared helper to [PR #494 — Expo action feedback](https://github.com/coopersully/personal-os/pull/494).
- [ ] Follow system light and dark on web and native, including changes while open. Remove the picker and its search results, recover old links and retain Profile autosave failure and recovery coverage.
- [x] Verify neutral primary actions, shared text and segments, system digits, meaningful badges, empty copy, named sheet dismissal and reduced disclosure motion.
- [ ] Run focused checks for Settings, Today, shared Tasks, Mail, Reviews, Finance and Calendar. Check formatting, lint, types, builds and browser behavior.
- [ ] Inspect the published head, base, scope and checks. Record blockers and residual risks before handoff.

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

- Shared verifier admission initially returned 75. Builds, type checks and browser checks need a free slot or hosted CI. A tracker-only Work map check may block merge under Markdown tracking. Full verification, independent review and manual acceptance remain required.
