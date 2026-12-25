# Finances walkthrough fixes

Cooper asked for a walk of every Finances screen and setup step on December 24, 2026, reviewed once
for UX and once for logic. He approved the findings and asked for a second audit the same day.
No amounts, accounts, people or merchants from production are recorded here.

Totals added up on every screen. The problems are wrong inputs, screens that apply different rules to
the same data, and setup that repeats itself and stalls at the end.

## Wrong money

- [x] **Pay twice a month reads as every two weeks.** A payday moved by a weekend or holiday fails the
      exact calendar test in `finance-cashflow.ts`, and setup cannot correct the schedule.
- [ ] **"Your share" ignores an unmatched repayment.** Support a repeating split on a bill, suggest
      likely repayments, and do not say "your share" when no split is recorded.
- [ ] **"Left to spend" counts every checking account.** Let each account opt out of everyday spending.
- [x] **"Left to spend" subtracts bills charged to a card.** `setup-draft.ts` and `payday-read.ts`
      never check which account pays.
- [ ] Show card balances due as their own line beside "left to spend".
- [x] **Budget groups add up raw expenses.** `budget-bucket-service.ts` counts transfers and card
      payments, and ignores refunds, splits and pending charges. Use the Spending calculation.
- [ ] **Some own-money moves count as spending.** Recognize brokerage buys and round-ups.
- [ ] **The agent's payday facts go stale.** Recalculate them after setup confirms pay or bills.

## Blocked or dead ends

- [x] **Setup's last screen will not finish and names the wrong reason.** Choose Later for automation by
      default and use one Finish setup button.
- [x] **Setup blocks a waiting budget even when it changes nothing.** Do not save a new profile version
      when every answer is the same.
- [x] **Any real profile change still blocked a waiting budget.** Notes, employment and insurance no longer
      do. Income, household, savings, debts and planning still ask for a new look.
- [x] **A blocked budget offered no way forward.** Its page now opens the budget for changes.
- [x] **Cash flow stayed empty after setup confirmed pay and bills.** Confirmed items now show on their next
      date, and interest is left out of the count. Setup still writes no schedule, on purpose: a bill with
      one stops moving to its next date when its charge arrives, until each payment is matched by hand.
- [ ] **A bill with a confirmed schedule needs every payment matched by hand.** Match clear charges
      automatically, as bills without a schedule already do. Then setup can write schedules.
- [ ] **Detail pages on the Mac have no Back or actions.**
- [ ] **"Needs your input" never asks the question.** Use the one-card decision with answers.
- [ ] **The setup budget step can stop with no history and no way to type an amount.**
- [ ] **Form labels collapse to one letter per line.**

## Setup

- [ ] Carry earlier answers forward, and save "skipped" as an answer.
- [ ] Show progress, and move the two display-preference screens to Settings.
- [ ] Back returns to the previous question. Finish later returns to Overview. Retire the old form.
- [ ] Ask about pay one deposit at a time, with salary last and optional.
- [ ] Save bills on the Bills page. Let one transfer be corrected on Not spending.
- [ ] Say how many transfers are hidden, and label a transfer into a card as a card payment.
- [ ] Show the year on old deposits, and treat a source as ended after two missed cycles.
- [ ] Do not claim a saved answer was updated when it was kept.
- [ ] Finished reads the current budget instead of this visit's.
- [ ] Ask which month a payment covers when rent is missing or doubled.
- [ ] Use a date picker, "Connect a bank", shorter missed-accounts copy and one Cancel.
- [ ] Say "nohmi needs a little more to make your budget" when there is no budget yet.

## Main screens

- [ ] Overview leads with what is left until payday, then the next bills and what needs an answer.
- [ ] Card debt sits directly under the amount left to spend.
- [ ] Income and Bills lead with active items, collapse the rest, and never call a past date "Next".
- [ ] Budget groups say "no limit set" instead of a zero limit.
- [ ] Replace category codes, internal line names and agent notes with plain words.
- [ ] Page titles match the sidebar.
- [ ] Choosing one option opens a small menu on wide windows.
- [ ] Trends and List name the same period.
- [ ] Messages name the item in the app, send one summary, and say when the agent could not answer.
- [ ] Automation and settings use everyday words.
- [ ] Accounts show the bank's name, a total for each tab, and closed accounts last.
- [ ] One category map and better merchant name casing.
- [ ] "Ready" means a usable result, and coverage has one message.
- [ ] Remove Detailed view and the old pages, after
      [PR 754](https://github.com/coopersully/personal-os/pull/754).

## Cooper's own data

These change production records, so they are his to confirm in the app.

- [ ] Set pay to twice a month, record the rent split, and match the repayment.
- [ ] Mark the checking account he does not use as savings.
- [ ] End old employers, and dismiss refund and card rows listed as income.
- [ ] Make a new budget after pay and rent are right.

## Evidence

First batch: [PR 755](https://github.com/coopersully/personal-os/pull/755). Ticked items are written and
tested there. The widget link and the packaged Mac confirmations still need a try on a device.

## Second audit

Covers dates, pending charges, refunds, goals, budgets and month close, then transaction editing, bank
connections, empty and error states, and the parts of the iPhone app that can be read in code or run
in a browser. Not covered: native iPhone behavior, limited access, live two-device changes, replacing a
disconnected bank end to end, and duplicate accounts.

### Wrong money

- [x] **Only the agent could mark a refund.** A deposit now offers "This is a refund" and links it to
      the purchase the person picks.
- [x] The deposit's page points out an exact match from the same shop.
- [ ] Bring those matches to the person instead of waiting for them to open the deposit.
- [x] A linked refund came off the deposit's own category. It now comes off the purchase's.
- [ ] Let a person undo a refund link.
- [ ] Decide whether a bill should step back when the charge that advanced it is later linked as a
      transfer or removed. Today the date stays advanced until the person edits it.
- [x] **A confirmed bill stuck on its old date when the charge differed by a cent or the bank called it
      a transfer.** Once that date passes, "left to spend" goes blank.
- [x] **A confirmed bill stuck when its price really changed or it was paid more than three days off.**
      Monthly and longer bills now match a charge up to a week off, and the bill's page asks "Is this
      the new price?".
- [ ] Bring the new-price question to the person instead of waiting for them to open the bill.
- [x] **Confirmed pay stuck on its old date when take-home changed slightly.**
- [x] **Agents could not correct a pay schedule.** `update_finance_income_stream` now takes how often pay
      arrives, both paydays and the next date, with the same checks and history as setup. The person
      still confirms the pay itself.
- [x] **Pay that changed by more than 8% stuck on its old date.** nohmi asks once whether it is the new
      pay or just this once. Monthly pay also matches a deposit up to a week off.
- [ ] Weekly, two-week and twice-monthly pay that arrives more than three days off still waits. A gap
      that size usually means the schedule is wrong, so ask for the paydays.
- [x] **Detected bills drift off their day.** The next date used an average gap, not the calendar.
- [x] **"Over pace" compared all spending with only some limits.** Rent with no limit made every other
      limit look overspent.
- [x] **"Left to spend" disappeared on payday and the day after a late bill.** It now reserves the late
      bill and says it is waiting for the paycheck.
- [x] **The agent's spendable figure uses a different formula from the screens.** The position read now
      also returns the amount the screens show, and tells the agent to quote only that one. The stricter
      figure stays as the check for budget changes.
- [ ] **Joint accounts scale the balance to the person's share but not the bills.** Needs a product
      decision.
- [x] **A budget tied to a pay source that ended has no payday.** It now uses the next confirmed one.
- [x] A net refund in a category with no limit now covers an overrun before any other line gives way.
- [x] Twice-monthly bills count once a month. Monthly totals, the cash reserve and money set aside before
      payday now follow the schedule the person confirmed.
- [x] Monthly pay due on the 1st but paid early on weekends is now learned as the 1st, not the 30th.
- [x] A month-end bill paid a day or two late settled on the 28th after February. nohmi now keeps the
      day the bill was due on.
- [x] Budget groups left out spending with no category without saying so. It now has its own row.
- [x] The agent read an unknown goal balance as zero. It is now empty until someone confirms it.
- [x] The Finances summary and Mac widget showed $0 saved for a goal nobody had confirmed. They now show
      the next goal with a confirmed amount, or none.

### Blocked or dead ends

- [x] **A month could never close while an investment account was in planning.**
- [x] **Buttons that ask first did nothing on the Mac and in the browser.** Bulk categorize, Cancel on a
      changed form, Remove transaction and Stop tracking.
- [x] Add a lint rule against calling the system alert directly in Finances.
- [x] **The Next bill widget and setup's Open Cash Flow led to an unavailable page.**
- [x] **The Mac said a bank needs reconnecting and gave no next step.** The account page now says to
      reconnect on the iPhone.
- [ ] Review connections opens the affected account.
- [x] **nohmi asked to confirm a transfer with no way to confirm one.** The transaction now offers "It's a
      transfer".
- [x] **A Finances notification on iPhone sent the person to a browser.** It opens the matching screen.
- [x] **Some questions asked for JSON.** A question with a nested answer now opens the chat.

### Upkeep and review

Found while cleaning up a real account with a year of history.

- [x] **A confirmed merchant rule skipped transactions already waiting.** Upkeep now applies it to them,
      including purchases the bank labelled a transfer when nothing pairs with them.
- [x] **Upkeep settled nothing.** One open question held back every prepared change in the run. Rules,
      exact card payments and linked transfers now settle before questions are prepared.
- [ ] Changes prepared from past answers, not from a rule, still wait while any question is open.
- [x] **Older payments to people counted as nothing.** Payments through an app such as Venmo or Zelle were
      stored as transfers, while newer ones counted. Upkeep now counts them as money out or in when no
      other account shows the other side. It asks about one payment per app at a time.
- [ ] Sort all payments to one person from one answer. The bank often sends only the app's name, so the
      person has to come from the app's own export or the person's notes.
- [x] **Exact card payments never matched.** A payment and its only matching receipt, up to six days
      apart, now link by themselves.
- [x] **Some payments still counted as nothing after that.** An unrelated purchase, or a transfer already
      matched to something else, was taken for the other side because the amount was the same. Only a row
      still waiting for its other side counts now. Check deposits and credit card charges the bank
      labelled as transfers are included too.
- [ ] Old round-ups into a savings space whose history the bank no longer sends each stay a question. They
      don't count as spending. The playbook says a round-up name alone is not proof.
- [ ] On a payday whose pay hasn't arrived, Payday shows today while planned bills run to the next one.
- [x] **Matched transfers stayed in review.** Linking now clears them, and upkeep clears older ones. A
      question about something else stays open.
- [x] **Returned wires were held as transfers.** Upkeep links a credit the bank calls a return to the one
      payment of that amount that left the same account in the ten days before, as a reversal.
- [x] **Setup's debts question had no answer for cards paid in full.** Entering them counted card spending
      twice. It now has that answer and says to leave those cards out.
- [x] **Approving a budget during upkeep ended the run.** Upkeep now starts over by itself and sends no
      notice about it.
- [x] **Budget status gave seven reasons, including a missing payday the glance shows.** Only one was
      real: the budget's accounts were not confirmed for the month, so nothing else was read. It now
      gives that reason and how to settle it.
- [x] **Repayments stored as transfers could not be matched.** A credit the bank reports as money in is
      now accepted while it still waits for another side, and is saved as money in.
- [x] **Refused repayment matches left questions nobody could close.** They close when the
      reimbursement is matched or cancelled, and upkeep closes any left from before.
- [x] **Confirming a budget's accounts started from a blank form.** It now starts with the newest approved
      budget and the US dollar accounts in planning. The person still reviews and confirms it.
- [ ] Decide whether approving a budget should confirm its accounts too. A confirmed month cannot be
      changed, and the product plan has the person confirm it separately.
- [x] **The glance looked stale to agents after edits.** It is worked out on every read. Its time is the
      oldest bank balance, and its count covers only questions already asked. The tool now says so.

### Correcting nohmi

- [ ] Offer to remember a corrected category, and allow renaming a merchant.
- [x] Add "Not a bill" and "Not income". They show on a pattern nohmi guessed, on its page and when
      its row is held. nohmi stops expecting it and never guesses it again; Resume brings it back.
      Deposits already received still count as income until their category changes.
- [ ] "Change cost" must let the cost change.
- [x] Editing, pausing or resuming a goal keeps its confirmed progress.
- [ ] Confirm goal progress and match payments in plain words, prefilled, with no required reasons.
- [ ] Add Undo to goals, account edits, notes, dates, limits and paused bills.
- [ ] Start Scenarios from the numbers nohmi has.

### Polish

- [x] An empty search says so.
- [x] Offer Clear search.
- [x] Offer Search all dates.
- [ ] Show the year on dates outside this year.
- [ ] Export on the Mac, or say it is in the iPhone app.
- [ ] Shorten sentence-long notice titles.
- [ ] Larger targets on ledger headings, and text in drawings that follows the text size.
