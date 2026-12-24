# Stop upkeep counting and announcing questions it already asked

From the Dec 24 read-only check of production. Follows
[the Dec 23 fixes](health-check-2026-12-23.md). Requested by Cooper.

## Findings

- **The count was wrong.** An upkeep run reported 346 questions created while the number waiting did
  not change. It counted every question it kept, not the ones it asked. The kept questions stayed on
  the same review, with the same request, so none was sent again by itself.
- **The run did notify again.** Any run that ended with questions sent "Finance has questions for
  you", even when it asked nothing new. Upkeep runs twice a day, so an unanswered backlog meant up
  to two repeat alerts a day.
- **One transaction could be asked about twice.** A question was matched by transaction and reason.
  A transaction already asked about, then flagged as a possible transfer, counted as a new question.
  The limit of 25 held these back, so none was sent, but they would have been once places freed up.
  In production 324 were held back. A sample of the backlog suggests most were this case.

## Done

- [x] `questions.created` counts only questions a run asked for the first time. `questions.reused`
  counts the ones already waiting. `questions.deferred` is unchanged. A repeated step reports the
  same numbers.
- [x] A transaction has one waiting upkeep question. If the reason changes, the person keeps the
  question they have, with its wording, and the transfer flag stays open for transfer review.
- [x] A question closed unanswered by a rebuild and asked again counts as reused.
- [x] A run that asked nothing new sends no push.

## Limits

- After a rebuild a question gets a new review record, so up to three may be texted again within the
  existing ceilings.
- If a run asks questions and then fails before it finishes, its failure is announced and the next
  run that keeps those questions stays silent. They still show in Finance review.
- Questions waiting in production are not closed or changed by hand. No migration.

## Remaining

- [ ] After deployment: the next upkeep run reports the waiting questions as reused, and sends no push
  if it asked nothing new.

## Evidence

- `finance-service`, `finance-maintenance-service` and `native-push-service` integration tests in
  `apps/api/src`.
