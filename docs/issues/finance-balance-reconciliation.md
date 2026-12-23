# Finance balance reconciliation and forecast scoring

[PR #628 — Finance balance reconciliation](https://github.com/coopersully/personal-os/pull/628). This Markdown checklist is the task record for this effort. It replaces the
stale draft [#533](https://github.com/coopersully/personal-os/pull/533), rebuilt against the
current Safe to spend basis (#578, #597). Stacked on #625; merge after it.

## Done

- [x] `finance_balance_snapshots` (migration 0235): every Plaid account projection records the
      bank's reported balance in the same transaction that writes it onto the account.
- [x] Reconciliation (`reconcileFinanceAccountBalance`): over the last 35 days, the change between
      the first and last settled daily closing balances (days at least two days old) must equal
      the posted movements between them, within a cent. States: `reconciled`, `broken` (with the
      unexplained `gapCents`) and `unverifiable` (with an open-ended reason).
- [x] Movements dated on the first or last day that post after that day's balance was read are
      timing, not a gap, when they account for the difference exactly (December 23).
- [x] Safe to spend withholds its amount when any synced spending account is `broken`: the verdict
      is unknown with the existing `balance_review` reason, so older clients keep parsing it. The
      glance names the account; the forecast lists `unreconciledAccounts`.
      `unverifiable` (for example, fewer than two settled snapshot days after deploy) does not withhold.
- [x] Ledger health returns `balanceReconciliation` per included bank account and a
      `balance_mismatch` repair suggestion for a broken one. MCP `get_finance_ledger_health`
      returns the same.
- [x] `finance_forecast_predictions` (migration 0236): each completed Finance maintenance pass
      records today's forecast once per planning day and scores forecasts whose payday passed
      at least two days ago against the daily closing balances (`hit`, `miss`, `unmeasured`).
      Ledger health returns `forecastAccuracy`. Scoring failure never fails upkeep; unscored rows
      are retried on the next pass. Master plan I8 supersedes the 400-day prune.
      Forecast scoring only reads the prediction window and keeps historical balance evidence.
- [x] Tests: domain units for reconciliation, scoring and glance wording; Postgres integration for
      snapshot writes during sync, withholding and recovery, forecast record and score, and the
      maintenance hook; api-client tolerance of new fields and reasons.

## Remaining

- [ ] Accept reconciliation and forecast accuracy in web and mobile ledger checks; the client
      implementation is in progress with evidence below. Released-client acceptance remains open.
- [ ] Manual accounts have no snapshots, so a forecast that includes one is `unmeasured`.
- [ ] Production evidence: watch the share of `broken` accounts after deploy. Banks that report
      a balance days before the posted transaction, or interest and fees without transactions,
      can produce false mismatches that withhold Safe to spend.

## What could still fail in production

The check depends on Plaid's `balances.current` meaning the same thing as the posted
transactions. Institutions that post interest, fees or holds without a transaction will read as
`broken` until the person repairs the account.

## Client evidence follow-through — December 18

Owner: Finance ledger worker, branch `cooper/plan-finance-ledger-054ed`. Based on merged master-plan
revision `6455c5361`; this records local implementation evidence, not deployment acceptance.

The shared presenter exposes account-local signed gaps, settled evidence dates, open-ended missing
evidence reasons, hits, misses, unmeasured and pending periods. Account names include institution and
masked suffix, falling back to account identity. Old API responses show unavailable evidence rather
than a verified zero. Manual-account periods without independent evidence remain unmeasured.
Web summaries refer only to assessed account balances. Expo account denial guards hide cached labels
and currencies; explicit checks also retry account reads. One action toast owns refresh outcomes.

Outcome lead verification on `5e477b2d3`: all 121 tests passed across
`packages/client-features/src/finance/ledger-checks.test.ts`,
`apps/web/src/features/finances/ledger-checks.test.tsx` and
`apps/mobile/src/features/finances/reviews.test.tsx` and
`apps/web/src/features/finances/payday-view.test.tsx`. The original mobile ledger failed the missing
balance-mismatch regression, and the original payday view failed the intraday-low regression.
This includes the single-error-toast and aligned same-day fixture repairs. The follow-up neutral
attention badge and overlap regression await the next test slot; category counts and account
mismatches are not summed into an issue total.

Payday rendering consumes optional debit-first fields, with a saved-response fallback. A local
$500 opening / $450 outgoing / $200 same-day income fixture distinguishes the $50 intraday low,
$100 floor, $50 protection gap and $250 close from an overdraft. Balance adjustments include pending
reserves; they are not labelled as settled actuals. The real producer integration remains open.
Independent review, affected consumer type checks, identified client builds and production mismatch
observations remain required before closure.
