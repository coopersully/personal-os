# Make the Finances numbers correct

Outcome: Finances answers "Am I okay?", spending and net worth from the evidence it already has.
First step of the December 23 plan to restore the iPhone app's polish. Cooper approved starting it
on December 23.

## Problems

- **No payday.** Only pay into a spending account could set a payday, so pay into savings gave none.
  A detected schedule could only be confirmed inside Finance setup.
- **One yes was not enough.** Bank interest counted as unreviewed pay, which withholds the answer.
  During setup, so did detected card purchases and patterns that had already ended.
- **Spending too high.** When a bank reports only the sending side of a move to an own account, it
  could never be paired, and it counted as spending.
- **Net worth blank.** One account without a balance blanked the whole total.

## Done

- [x] Leave a debit that names an own account on the same connection out of spending.
- [x] Let confirmed pay into savings set the payday when no pay goes to checking, adding no money.
- [x] Stop interest and small deposits from withholding the answer.
- [x] Stop card charges and lapsed patterns nobody confirmed from withholding the answer in setup.
- [x] Ask "Is this your paycheck?" on Overview and Payday.
- [x] Show cash, investments and net worth without unreadable accounts, naming them.

## Limits

- The savings payday is Claude's reading of an open question to Cooper. Undoing it is one function,
  `financePaydaySources`.
- A bill due just after a savings payday is not reserved, as with checking pay. The person has to move
  the money over first, and Payday says so.
- The transfer rule needs the bank's own "to … 1234" wording. Vaguer rows still wait for review.
- "Not my pay" has no Undo, because the API has no way back to an unanswered schedule. Finance setup
  can bring it back.
- The older web app and agents still see net worth as unavailable, with `partial` beside it in the
  account list.

## Remaining

- [ ] After deployment: check in production that named own-account moves left spending, and that one
      yes gives a payday.
- [ ] After the next iPhone build: check the question and net worth on a phone.
- [ ] Give the agent-only questions choices a person can answer.
- [ ] Stop suggesting repeat purchases as bills.
- [ ] Join one shop's bank spellings under one name.
- [ ] Clear the backlog of old review items.

## Evidence

- Unit tests cover the transfer rule, savings pay, interest, the suggestion and partial totals.
- Integration tests on PostgreSQL cover the question through to a payday, and forecast, glance and
  setup with savings pay.
