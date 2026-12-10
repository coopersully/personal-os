# Main CI repair, December 9, 2026

Tracked here instead of Linear: both Linear workspaces had reached the free-plan issue limit.
Scope belongs to [NOH-264](https://linear.app/nohmi/issue/NOH-264/restore-local-pnpm-verify-on-main-motion-test-format-and-stale-package).

## Why main failed

GitHub Actions could not run while billing failed, so #462, #489, #495 and later merges landed
without CI. Main (`bfff1b55`) then failed CI, and the production controller does not deploy a
failing main.

## Issues

| # | Issue | Cause | Fix |
| --- | --- | --- | --- |
| 1 | Lint fails on `apps/web/src/components/motion-provider.test.ts` | Formatting | Reformatted |
| 2 | Seven web `app.test.tsx` Finance tests fail | #462 made Finance Overview read `getFinanceSpending`; the shared mocks never provided it, so the page opened the reconnect dialog | Mock rejects by default; the Finance fixture returns a spending total |
| 3 | `finance-onboarding.test.ts` fails | #489 gave the Mail scan schema `capped: false` by default | Fixture includes `capped` |
| 4 | Two `imap-connector.integration.test.ts` tests fail | #495 trusts only authentication results from a named authserv-id, and the IMAP connector names none, so generic IMAP verdicts stay `unknown` | Expectation updated; the second test failed only because the first stopped partway |
| 5 | `connector-service.integration.test.ts` flakes | Two mailboxes share a `createdAt`, so ordering depends on random ids | Assert the set, not the order |
| 6 | Coverage below the repository floors | Code merged without CI had untested branches | Added the missing tests; floors unchanged |

No production code changed.
