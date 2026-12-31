# Finances: wrong numbers and unclear pages

Cooper asked on Dec 30, 2026 to go through every Finances page on production. A month showed about
three times its real housing cost, categories were wrong, and the pages were hard to read.

## Causes and fixes

- [x] **Returned wires counted as spending.** A payment and the credit that brought it back were linked,
  but the credit was marked as a transfer and was ignored. Now the pair leaves every month, and a
  refund marked as a transfer still comes off its purchase.
- [x] **Look-alike returns were never linked.** Several payments of one amount, all returned, now pair
  in order. The wording also covers "reversal", and the window is 30 days.
- [x] **Bank codes sat beside plain categories.** `FOOD_AND_DRINK` and Dining were two categories. Sync now
  stores the plain category, and migration `0301_plain_finance_categories` moves existing charges,
  splits, rules, limits and buckets over. The bank's code is kept as evidence. No category row is deleted.
- [x] **Cancelled bills were still expected** in the month's outlook.
- [x] **Moves between accounts at one bank were asked about.** When both sides use the bank's own wording
  and match only each other, they are linked. "Needs your input" no longer lists such moves.
- [x] **Shop names were mangled** ("Joe S Pizza", "Mta"). Names keep the bank's punctuation. A name a
  person chose stays.
- [x] **Accounts said Plaid instead of the bank's name.** The name is read from the institution once.
- [x] **Pages warned about nothing.** "Partial total", "Unknown coverage" and "Missing coverage" appeared
  on every month, because no one checks each day against a statement. They now show only for a known gap.
- [x] Months fits its table to the page, and leaves out a net worth row with no values.
- [x] A month opened from Months is named in Spending instead of "This month".
- [x] Plan lines show names and not keys, and an empty ring and limits notice are gone.
- [x] Overview leaves out "What changed" when nothing has. Overview and Plan drop "Detailed view".

## Remaining

- [ ] After deployment: correct the affected records on the production account, then check every month's
  housing and category totals against its transactions.
- [ ] Click through every page again on production, wide and narrow.
- [ ] Remove "Detailed view" from Accounts and Spending once their last tools have moved.

## Limits

- A payment returned after more than 30 days is linked by hand, because the match is less certain.
- A category rule still applies to new charges and to ones waiting for review, not to settled history.
- Migration 0301 cannot be undone automatically. The bank's own code stays on each transaction, so the
  earlier category can be worked out again.

## Evidence

- `plain-finance-categories-migration.integration.test.ts`: the move, against PostgreSQL.
- `recognition`, `returned-payment`, `internal-transfer`, `spending-contributions` and `months` tests.
- `service.guards.integration.test.ts`: returned wires and moves inside one bank are linked once.
