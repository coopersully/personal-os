# Finance: turn on the monthly close

The close storage (migration 0242) existed, but nothing wrote to it, and only a person checking a
statement could prove a month. Finished months must close by themselves so rollover carries real
money. Contract: [monthly rollover](../product/finance-workspace-plan.md#monthly-rollover).

## Behavior

- [x] Prove a month from the bank's own balances as well as from a checked statement.
- [x] Close finished months automatically, oldest first, without any push or text.
- [x] Wait while a purchase has no category or the month before is unclosed.
- [x] Budget room, category status, monthly work and the rollover route read recorded closes.
- [x] A recorded close survives later timezone and planning-account changes. Only reopen corrects it.
- [x] Live account entitlements replace the test-supplied grants for every read, write and retry.
- [x] `GET`/`POST /v1/finances/budget/close`, `get_finance_month_close` and
      `record_finance_month_close`, listing every blocker at once.

## Evidence

- [x] Integration: automatic close, missing transaction, uncategorized purchase, retry spacing,
      late posting, blockers, start fresh, dependent carry correction, lost-response replay
      (`budget-rollover-service.integration.test.ts`).
- [x] Unit: balance proof (`balance-reconciliation.test.ts`), route, client and MCP tool tests.
- [x] Full CI on [PR #716](https://github.com/coopersully/personal-os/pull/716).
- [ ] First real close in production. Balances have been recorded only since mid-December 2026, so
      December needs a checked statement and January 2027 can close from about February 4.

## Later

- [ ] Reopen control in the Expo app. The Budget card already shows money carried over.
