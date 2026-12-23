# Fix what the Dec 23 production health check found

Four items from the daily read-only check of production. Follows
[the Dec 22 fixes](health-check-2026-12-22.md).

## Findings

- **Upkeep run stuck for 18 hours.** The run prepared its evidence at 2:01 PM ET on Dec 22 and waited
  for an agent to check it. The scheduled agent checked in at 8:17 PM ET and did not. Nothing ended
  that wait, and a waiting run stops every later one. Why the agent skipped it is not known; the
  evidence is several pages of about 83 KB, which is a likely reason and not a proven one.
- **Calendar no-op writes.** Already fixed by PR 727. The 4,483 changes were in the 24 hours before
  it went live at 3:54 PM ET. In the 11 hours checked after it, no event update was recorded.
- **34 Mail questions.** The history import brought in 34 starred conversations with no recorded
  place. The next Mail upkeep would have stored each one as a separate review item.
- **SoFi $4,933.00 and Amex $4.63.** No money is missing. The check compared the first and last
  day's balances and assumed every transaction dated on those days was on one fixed side of them.
  SoFi: a $5,000.00 deposit dated on the last day posted after that day's balance, less a $67.00 debit
  dated on the first day that posted after that one. Amex: $33.08 of last-day charges and $28.45 of
  first-day charges, the same way. The 88 SoFi transactions without source facts are from 2024 and
  unrelated.

## Done

- [x] Close a run whose evidence is not checked within six hours, as completed with questions. Its
  candidate is retired unapplied, its questions are not asked, and no push is sent. Status, history and
  `explain_finance_upkeep_blocker` say why and what to do next.
- [x] An answer that was waiting on such a run is not marked as handled. Finance chat messages it never
  replied to go back to waiting, so the next run or reply still answers them.
- [x] Finance screens say such a run closed without changes, not that it has questions.
- [x] Treat first-day and last-day transactions as timing when they account for the gap within a cent.
  Up to eight are tried in any combination; above that, only whole days. Monthly closes are unchanged.
- [x] Stop suggesting a repair for transactions older than the 24 months a repair can read.
- [x] Suggest a place for each Mail conversation from its latest message: who wrote last, whether the
  sender is automated, and whether it is within 30 days.
- [x] One review item for all of these questions, down to the last one, shown as a stack in Expo with "Accept all".
- [x] `POST /v1/mail/questions/answers` and `answer_mail_questions`. Each answer is saved on its own;
  one whose question changed is returned as skipped.

No Finance record was changed by hand, and no migration was needed.

## Limits

- A missing transaction whose amount equals a combination of first-day and last-day transactions
  would read as timing until the window moves past those days.
- If the scheduled agent keeps skipping the check, each run closes after six hours and the next starts.
  Making the evidence smaller is the next step if that happens.
- An iPhone app installed before this change keeps one item per question until its next build.
- The older web app opens the existing Mail stewardship page for the stack, without suggestions.
- Answering a question changes only where nohmi files the conversation. Stars in Gmail stay.

## Remaining

- [ ] After deployment: run 5a7bf44a is closed and the next scheduled run starts.
- [ ] After deployment: SoFi Checking and Amex Gold read as reconciled.
- [ ] After deployment: Mail status lists a suggestion for each question.
- [ ] A full day of Calendar changes after PR 727 stays near zero.

## Evidence

- `balance-reconciliation` in `packages/domain`; `maintenance-service`, `maintenance-tick`,
  `account-repair` and `native-push-service` in `apps/api`.
- `mail-question-suggestions`, `mail-review-projection`, `mail-stewardship-service` and the
  `mail-stewardship` route in `apps/api`; the workspace-agent `mail-stewardship` integration test.
- `item-review` in `apps/mobile/src/features/decisions`.
