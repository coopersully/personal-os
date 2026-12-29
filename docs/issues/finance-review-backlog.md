# Clear the Finance review backlog and keep it from coming back

Production showed more than 600 Finance questions on Dec 28, 2026. Requested by Cooper. Follows
[the Dec 22 fixes](health-check-2026-12-22.md), which limited new questions but left the old ones.

## Findings

Read-only counts from production, Dec 28.

- **One run made them.** 627 of the 631 questions waiting on the person came from one upkeep run on
  Dec 18, which asked about every unsorted transaction in more than two years of history. The limit of
  25 arrived four days later and only counts new questions.
- **Sorted transactions kept their question.** 234 of them were about transactions an agent had since
  sorted. `classifyTransactions` and `splitTransaction` cleared the review flag and left the case open.
- **The backlog blocked itself.** With more than 25 open, upkeep could never ask a better question.
- **Old charges came first.** Questions were ordered by amount alone, so a charge from 2024 could be
  asked before one from last week.
- **Two records for one transaction.** 301 transactions also carry a possible-transfer case. Those
  are machine work and are not asked, so they are not in the 631.
- **New people.** The limit already held a new account to 25 questions. A two-year import would still
  have kept answered questions open and asked about the oldest large charges first.

## Done

- [x] Sorting or splitting a transaction closes its open category question, unless the result is still
  marked for review.
- [x] Upkeep closes category questions left open on sorted transactions.
- [x] Upkeep takes back waiting questions beyond 25. The transaction keeps its review flag, and a later
  run asks again when there is room.
- [x] Recent charges (90 days) are asked first, then one question per older merchant.
- [x] A question the person has started to answer, a transfer or repayment question, and a question
  opened by an agent are never closed by this.

## Limits

- Taking a question back does not sort the transaction. Its category stays the bank's guess.
- Payments through apps such as Venmo carry no name, so one answer cannot sort the others.
- Closed cases keep the cause (`already_sorted` or `over_question_limit`) in their resolution. There is
  no one-tap undo; upkeep asks again by itself.

## Remaining

- [x] After deployment: the next upkeep run cleared the backlog. Production fell from 631 waiting
  questions to 29 on Dec 28, upkeep questions and those opened by an agent together.
- [x] Old app payments without a name are filed under a category of their own, as Cooper chose.

## Evidence

- `answered-reviews.integration.test.ts`: 150 questions over two years fall to the limit, answered ones
  close, a started answer and a transfer question stay, and a second run changes nothing.
- `question-limit.test.ts`: order of recent and older questions.
