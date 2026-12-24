# Find real bills and explain every Finances setup step

Pull request: [748](https://github.com/coopersully/personal-os/pull/748). Requested by Cooper on Dec 24, 2026: setup never says what a bill is, and lists many things as
recurring that aren't. The rule for all onboarding is in
[design principles](../design/principles.md#say-what-youre-asking).

## Findings

A read-only walk of production found the causes. No amounts, accounts or merchants are recorded here.

- Almost everything listed as a bill was a habit, a moved payment or a bill that had ended. The
  schedule was an average of gaps, so irregular visits passed.
- A bill nohmi guessed was never withdrawn once its charges stopped fitting, or after its account was
  disconnected. One on a disconnected account also blocked the whole estimate.
- A merchant's bill and its other charges were averaged together.
- Bank interest was offered as pay and could set the next payday.
- Setup asked "All correct?" without saying what a bill is or why each one was listed.

## Done

- [x] New bill rules, in [how nohmi finds bills](../product/finance-bill-detection.md).
- [x] Guessed bills are withdrawn when their charges no longer show one. Confirmed bills stay.
- [x] Interest and card or loan deposits are not offered as pay. Payday falls back to pay in savings.
- [x] Every setup step says what it needs, what its words mean and what the answer changes.
- [x] Each bill in setup shows its latest charges and account.
- [x] Confirmed bills answer the closing question about bills, so it is not asked twice.

## Remaining

- [ ] After deployment: the production list holds only current bills, and the estimate is not blocked.

## Evidence

- `apps/api/src/finance/bill-detection.test.ts` and the bill tests in
  `finance-service.integration.test.ts`, with invented merchants.
- The rules were run against the owner's real history outside the repository, for today and past
  dates.
- `setup-flow.test.tsx`, `setup-draft.test.ts`, `person-facts-service.integration.test.ts` and
  `onboarding-evidence.test.ts`.
- The 18 Postgres integration files that touch bills or pay pass (718 tests).
