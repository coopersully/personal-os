# CI repair follow-up

[PR #535 — CI repair](https://github.com/coopersully/personal-os/pull/535) follows [PR #532 — main CI repair review](https://github.com/coopersully/personal-os/pull/532) and the [incident record](../engineering/incidents/2026-12-09-main-ci-repair.md). Markdown tracks this assignment.

## Acceptance checklist

- [x] Integrate main `409f1dad` with the original head `27b90e5d`. Both are parents of `1f4d28ed`. No conflicts or runtime edits.
- [x] Reproduce the nested UUID collision. Keep 9911 in both the mailbox ID and the card. Compare the entire persisted scan against the expected progress so added fields and changed values fail. See [connector reliability](../engineering/connector-reliability.md#finance-setup-look-through-mail).
- [x] Render the Spending route until the loaded empty selection is visible. A title alone appears during loading.
- [x] Require a valid ritual control and only a `timeZone` error on invalid input.
- [x] Preserve the generic IMAP trust correction and check unknown verdicts with no trusted server.
- [x] Review the integrated diff and exercise the negative storage case.
- [x] Record focused tests, formatting and verification limits.
- [x] Publish the test changes at `90d91e26` to the existing PR. Verified the open, non-draft state, main base, Work map and five-file diff.
- [ ] Obtain [hosted checks](https://github.com/coopersully/personal-os/pull/535/checks) for the final head, including lint, type checks and builds, then independent review.

## Evidence and limits

- AC-02 / CS-14. The old substring check rejected a harmless nested mailbox UUID. With an isolated PostgreSQL container, `pnpm exec vitest run --maxWorkers=1 apps/api/src/finance/mail-accounts-service.integration.test.ts -t 'looks in the background'` rejected a temporary injected mailbox subject containing `Fwd: statement 9911` at the strict equality assertion. The injection was removed.
- The first Spending probe timed out while the lazy Finance workspace was loading. In a grouped run the new render test passed, while the existing Overview and navigation tests exceeded their five-second local timeout. No shared timeout or gate changed.
- AC-01 / AC-03 / AC-04. The original PR references remain for provenance. This task uses Markdown. Independent review and complete candidate verification remain required before merge. A legitimate new persisted field will require updating the expected shape.

## Verification receipts

- `CI=true pnpm exec vitest run --maxWorkers=1 apps/api/src/finance/mail-accounts-service.integration.test.ts packages/domain/src/ritual.test.ts packages/domain/src/mail-ingest.test.ts apps/web/src/app.test.tsx -t 'looks in the background|ritual edges|parseMailAuthenticationResults|prioritizes Finance metrics|renders the empty Finance Spending|shows each Finance page'` exited 0. All 11 selected tests passed across four files, 336 skipped. This includes the clean PostgreSQL rerun after the negative probe.
- `pnpm exec biome check apps/api/src/finance/mail-accounts-service.integration.test.ts apps/web/src/app.test.tsx packages/domain/src/ritual.test.ts` passed with one existing Today non-null assertion warning. `git diff --check origin/main HEAD` and the PR body check via `bash .codex/scripts/check-pr-body.sh` passed.
- The shared verification runner returned 75 on three attempts because another verifier held the host slot. Local `pnpm check:repo`, `pnpm lint`, `pnpm typecheck` and `pnpm build` did not start. The first published check snapshot showed queued CI, a successful GitGuardian check and neutral CodeRabbit. No full verification or merge claim.
