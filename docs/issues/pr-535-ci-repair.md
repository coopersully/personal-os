# CI repair follow-up

[PR #535 — CI repair](https://github.com/coopersully/personal-os/pull/535) follows [PR #532 — main CI repair review](https://github.com/coopersully/personal-os/pull/532) and the [incident record](../engineering/incidents/2026-12-09-main-ci-repair.md). Markdown tracks this assignment.

## Acceptance checklist

- [x] Integrate main `409f1dad` with the original head `27b90e5d`. Both are parents of `1f4d28ed`. No conflicts or runtime edits.
- [x] Reproduce the nested UUID collision. Keep 9911 in both the mailbox ID and the card. Compare the entire persisted scan against the expected progress so added fields and changed values fail. See [connector reliability](../engineering/connector-reliability.md#finance-setup-look-through-mail).
- [x] Render the Spending route until the loaded empty selection is visible. A title alone appears during loading.
- [x] Require a valid ritual control and only a `timeZone` error on invalid input.
- [x] Preserve the generic IMAP trust correction and check unknown verdicts with no trusted server.
- [x] Review the integrated diff and exercise the negative storage case.
- [ ] Record final focused tests, formatting, lint, type and build evidence.
- [ ] Publish to the existing branch, verify the PR and record remaining gates.

## Evidence and limits

- AC-02 / CS-14. The old substring check rejected a harmless nested mailbox UUID. With an isolated PostgreSQL container, `pnpm exec vitest run --maxWorkers=1 apps/api/src/finance/mail-accounts-service.integration.test.ts -t 'looks in the background'` rejected a temporary injected mailbox subject containing `Fwd: statement 9911` at the strict equality assertion. The injection was removed.
- The first Spending probe timed out while the lazy Finance workspace was loading. In a grouped run the new render test passed, while the existing Overview and navigation tests exceeded their five-second local timeout. No shared timeout or gate changed.
- AC-01 / AC-03 / AC-04. The original PR references remain for provenance. This task uses Markdown. Independent review and complete candidate verification remain required before merge. A legitimate new persisted field will require updating the expected shape.
