# Finances runbook

## Choose the right fixture

Use `pnpm fixtures:list` for logins and [the fixture catalog](../../../../docs/engineering/qa-fixtures.md)
for the complete scenario map. Run `pnpm qa:finance --strict --calendar` for isolated
service checks. Add `--quick` to include focused tests. The command uses a separate
database. For a visual pass, use the loaded worktree fixtures and the actual Expo
and web routes. Keep bank connections and transactions fictional.

The [Finance contract](../../../../docs/architecture/0003-finance-intelligence.md) covers
the workspace. Visit `/finances`, `/finances/transactions`, `/finances/spending`,
`/finances/budgets`, `/finances/cashflow`, `/finances/subscriptions`,
`/finances/health`, `/finances/profile`, `/finances/review` and `/finances/accounts`.
Follow redirects to the current views.

## Overview and income

- Open `/finances` with `demo+full@nohmi.test`. A fresh load has four accounts,
  $23,625.34 in cash, $42,850 in investments, $1,247.50 in debt and $65,227.84 net worth.
  Gross salary is $145,000. Two $4,125 deposits each month give $99,000 annual
  take-home, displayed as about $100,000. Preserve exact cents for planning.
- Match the selected month, account scope, pending setting, personal or gross cost
  and coverage when comparing Spending against transaction details. Compare the
  review count with the open cases for that owner. These totals change with the
  local date and edits. On Dec 12, 2026 the isolated demo leaves $5,625.34
  through Dec 15 after $2,800 rent. Use the corresponding row from the command
  on other dates.
- `qa+empty@nohmi.test` should show an empty budget and no invented balance or activity.
  `qa+loaded@nohmi.test` has an incomplete budget and unconfirmed pay.
- Use `qa+finance-setup@nohmi.test` for one linked paycheck and four bills.
  Use `qa+finance-preview@nohmi.test` for two payroll labels. Confirm one
  relationship explicitly. The old final payment and the refund must stay out
  of recurring income. Before confirming pay, no payday amount should appear.
- Compare `qa+finance-switch` with `qa+finance-job` at `@nohmi.test` after a reload.
  The same deposits have different owner decisions. Only the processor switch
  carries forward the original job identity. The concurrent user has two payday
  choices. The split user has one choice and two income components.

## Transactions, budget and review

1. Open `/finances/transactions` and `/finances/spending`. Verify that pending
   activity, expenses, refunds and transfers are distinguishable without color.
   Transfers between the person's accounts stay out of spending.
2. Open `SQ *UNKNOWN POPUP 8821` on the demo. Confirm the uncategorized $78.25
   expense, 42% confidence and option to categorize. Follow the review link and
   verify that it opens the same evidence.
3. In `/finances/budgets`, check the approved $8,250 monthly plan independently of
   a proposed revision. Confirm the month, category limits and their actual usage.
   Switch months and verify the selected period follows. Check export, editing
   and the contribution details for Dining, Groceries and Subscriptions.
4. On `qa+finance-ledger@nohmi.test`, verify a $125.60 receipt with a $60
   reimbursable share, $25 received and $35 outstanding. The previous $85 bill
   is paid. The next $85 comes out of $4,000 before the $2,600 payday. Expect
   $3,915 left and a closing $6,515 in Cash Flow through payday.
5. On `qa+finance-import@nohmi.test`, inspect the edited lunch, opposite bank
   transfers and the confirmed duplicate. Rerun the strict check to verify
   review evidence survives maintenance.

## Accounts and recovery

Use `/finances/accounts` and `/finances/health`. Check that the two purchases
on `qa+finance-currency@nohmi.test` retain their separate EUR and USD labels
after reopening. On `qa+finance-reconnect@nohmi.test`, verify the action to renew
authorization. On `qa+finance-gap@nohmi.test`, check the missing statement dates.
The older `qa+recovery@nohmi.test` combines multiple failures, including unknown currency.
Check that repeated navigation loads the Plaid script once.

## Responsive pass

Check the actual iPhone simulator or device and the web workspace at 390 × 844
and desktop width. Verify a single workspace header, consistent side padding,
a visible focused input and confirmation action with the keyboard open, and
alphabetical account lists. Check narrow tables, long pay source names, large text,
back navigation and repeated account switching. Restore any shared fixture edits
after the pass.
