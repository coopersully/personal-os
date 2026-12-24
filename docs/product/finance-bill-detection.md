# How nohmi finds bills

A bill is something the person is charged for on a schedule, still today: rent, a phone plan,
insurance, a subscription. Going back to the same place is a habit. Moving money and paying off a card
are neither. The rules live in `apps/api/src/finance/bill-detection.ts`.

## What counts

nohmi looks at one merchant's settled charges on one account and sorts each charge.

| Kind | Examples | A bill when |
| --- | --- | --- |
| Moved money | Transfers, person-to-person payments, card payments, investing | Never |
| Obligation | Rent, utilities, insurance, storage, loans, subscriptions | It comes on a steady schedule. The amount may change. |
| Food | Charges sorted as groceries, dining or coffee | Never |
| Everyday | Shopping, rides, pharmacy, travel | The same amount to the cent comes on the same day of the month, four times or more |
| Anything else | A gym, a club | The amount and the schedule both hold steady |

- A category the person, a rule or their agent chose counts for more than the bank's label. A person-to-person
  payment categorized as rent is rent.
- A merchant can have a bill and other charges. Only the charges that make up the bill set its amount
  and date.
- Rent paid by hand may land on different days. The same amount in three or more separate months is
  enough.
- Two matching charges a year apart are a yearly bill, if the merchant charged nothing else.
- The amount is the newest price once it has repeated, otherwise the average.
- A price change keeps the bill: a steady price, then another on the same schedule, up to double or
  down to half. Four charges are needed across both prices.

## When a bill goes away

- A bill whose next charge is late by more than a few days (weekly 4, every 2 weeks 5, monthly 10,
  quarterly 15, yearly 14) has stopped. Rent paid by hand gets 10 more.
- An account that is disconnected or left out of planning has no bills. nohmi counts from the
  account's last successful sync, so a failing connection doesn't look like a stopped bill.
- Every refresh withdraws a bill nohmi found by itself once its charges no longer show one. It comes
  back if the charges do.
- A bill the person confirmed, added or removed is never changed by this.

## Limits

- A bill with fewer than three charges is not found, except a yearly one with two. The person can add
  it from one charge.
- A bill whose amount and day both change, with no category that says what it is, is not found.
