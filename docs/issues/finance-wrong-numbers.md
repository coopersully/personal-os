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

## Payday

- [x] **nohmi stopped knowing the next payday.** Pay confirmed as every two weeks really came twice a
  month. One deposit fell outside the three-day window, and a confirmed schedule was never read again.
  It now corrects itself from steady deposits.
- [x] The correction is said on Overview and Payday, with Undo. Undoing it stops nohmi from making the
  same correction again.
- [x] Pay that comes a few business days early is recognized as twice a month, though no date repeats.
- [ ] After deployment: see the next paycheck move the payday on in production.

## Second pass, after the first release

- [x] **Someone's share came off the wrong part of a split.** Rent and a deposit paid together, with a
  roommate's share of the rent, could lower the deposit. The share now comes off the first part listed.
- [x] **The Transfers part of a split counted as spending,** such as cash still in a wallet.
- [x] **A dispute linked as a refund couldn't be corrected.** The credit counted in its own month and the
  charge in another. Relinking the same two entries as a reversal now replaces the link.
- [x] **Cut-off shop names ran into the city** ("Corner Piznew") and kept "AplPay". Both go, everywhere.
- [x] **Rent was called a one-off when the landlord changed.** A purchase that size most months in the
  same category is a habit, whether or not it is listed as a bill. Each part of a split is judged by itself.
- [x] **Moves between a person's own accounts looked flagged** in Transactions, and filled the first page
  of "Needs your input", which then said nothing was waiting.
- [x] **Hundreds of settled questions buried the Finances chat.** A question whose review closed is left
  out, and out of the unread count, unless the person replied to it.
- [x] A group of transfers that was matched some other way leaves the chat too: approving it did nothing.
- [x] Budget said "No category limits set" above a list of planned amounts.
- [x] Accounts nohmi no longer follows sit under "Not tracked", so an old copy of a card isn't listed as
  a second card.
- [x] Interest from several savings accounts names the account on each row.
- [x] A plan line keyed in one lowercase word reads as a name. Icons match whole words, so personal care
  is not a car and take-home pay is not a house.

## Remaining

- [x] Correct the affected records on the production account and check every month's housing and
  category totals (Dec 30, 2026).
- [x] Click through every page again on production, wide.
- [ ] After deployment: look at the second pass on production, and at a phone's width.
- [ ] Remove "Detailed view" from Accounts and Spending once their last tools have moved.

## Limits

- A payment returned after more than 30 days is linked by hand, because the match is less certain.
- A category rule still applies to new charges and to ones waiting for review, not to settled history.
- Migration 0301 cannot be undone automatically. The bank's own code stays on each transaction, so the
  earlier category can be worked out again.

## Evidence

- `pay-calendar.test.ts` and `payday-service.integration.test.ts`: early pay, the wider window, a wrong
  confirmed schedule corrected once, and the cases that stay with the person.
- `plain-finance-categories-migration.integration.test.ts`: the move, against PostgreSQL.
- `recognition`, `returned-payment`, `internal-transfer`, `spending-contributions` and `months` tests.
- `spending-contributions`, `account-ledger-service`, `shops`, `merchant-identity`, `months-projection`,
  `appearance`, `conversation-service` and `service.integration` tests, and the Finances screens: the second pass.
- `service.guards.integration.test.ts`: returned wires and moves inside one bank are linked once.
