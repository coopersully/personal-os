# Months in Finances

What comes in, goes out and is kept each month, as an average or for one month. Requested by Cooper on
Dec 28, 2026; mockups approved Dec 29 with one condition: no existing page is removed. The rules are in
[the Finances page specification](../design/pages/finances.md#months).

## Done

- [x] `GET /v1/finances/months`: this month and up to six before it, worked out at read time from the same
  evidence as Spending. No new tables and no migration.
- [x] Averages from finished months only. Partial, settling, incomplete and unreadable months are named and
  left out. One unreadable month no longer hides the others.
- [x] Net worth change per month, split into kept and markets. Cash and card balances before nohmi's first
  record are worked back from transactions, and only where the recorded balances agree.
- [x] Spending fixes the totals depend on: several card payments of the same amount settle when the cards
  received as many, and money the bank says went into savings or investments no longer counts as spending.
- [x] iPhone: Months, In, Out, one category, Net worth. Browser and Mac: the picture and the full table.
- [x] Ways in: a card and a menu row on Overview, By month on Spending and Accounts. Every page that
  existed is still there.
- [x] Last month in one sentence on Today and Overview from the 4th to the 10th, once per device.
- [x] A yes or no for a limit that keeps being passed, with Undo.
- [x] `get_finance_months` for agents, with the same figures.

## Limits

- Investment accounts have no balances before nohmi first recorded them, so months before that show no net
  worth change while such an account is in the plan. History for investments is a separate Plaid product.
- A card payment without a matching half in a linked account still counts as spending.
- "Seen" and "Keep" are remembered on each device, not across them.

## Remaining

- [ ] After deployment: compare production's Out with Spending for a finished month.
- [ ] Look at the pages in the installed iPhone app.

## Evidence

- `months-service.integration.test.ts` against PostgreSQL: Out equals Spending for each month, In less
  Out is Kept, categories add up to Out, net worth splits into kept and markets.
- `months-projection.test.ts`, `months-balances.test.ts`, `months-words.test.ts`: averages, reasons, working
  balances back, and every sentence.
- `months.test.tsx`, `months-shapes.test.ts`: every page, the card, the table, the limit and its Undo.
- Each page was drawn with sample data at iPhone and desktop widths and compared with the mockups.
