# Brand kit

[PR #504 — Brand kit](https://github.com/coopersully/personal-os/pull/504) targets main. This checklist tracks the assignment in Markdown.

## Scope and acceptance

- [x] Reconcile main. Preserve the [Today verdict](../product/master-design.md#today-briefing-contract-decided-december-7-2026), rituals, shared project names and assignees.
- [x] Separate the [brand kit](../design/brand-kit.md) and [cohesion decisions](../design/plans/design-cohesion-audit.md) from Expo feedback. Keep the [feedback contract](../design/feedback.md) and verify pending completion, failure and revision-aware Undo. Leave the shared helper to [PR #494 — Expo action feedback](https://github.com/coopersully/personal-os/pull/494).
- [ ] Follow system light and dark on web and native, including changes while open. Remove the picker and its search results, recover old links and retain Profile autosave failure and recovery coverage.
- [ ] Verify neutral primary actions, shared text and segments, system digits, meaningful badges, empty copy, named sheet dismissal and reduced disclosure motion.
- [ ] Run focused checks for Settings, Today, shared Tasks, Mail, Reviews, Finance and Calendar. Check formatting, lint, types, builds and browser behavior.
- [ ] Inspect the published head, base, scope and checks. Record blockers and residual risks before handoff.

## Dependencies and exclusions

Keep existing stored preferences untouched. Schema cleanup, transaction and goal soft delete, full workspace typography and skeleton adoption, discard dialogs, boot screen and font migration require independent work. Task animation, swipe haptics, sound and device testing belong with Expo feedback. The brand change must not suppress a pending toast without equivalent row feedback.
