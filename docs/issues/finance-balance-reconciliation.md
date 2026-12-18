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

- [ ] Show reconciliation and forecast accuracy in the web and mobile ledger checks; today they
      appear through the existing repair suggestions and the glance reason only.
- [ ] Manual accounts have no snapshots, so a forecast that includes one is `unmeasured`.
- [ ] Production evidence: watch the share of `broken` accounts after deploy. Banks that report
      a balance days before the posted transaction, or interest and fees without transactions,
      can produce false mismatches that withhold Safe to spend.

## What could still fail in production

The check depends on Plaid's `balances.current` meaning the same thing as the posted
transactions. Institutions that post interest, fees or holds without a transaction will read as
`broken` until the person repairs the account.
