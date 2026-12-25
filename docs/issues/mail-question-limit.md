# Keep Mail from asking dozens of questions at once

Outcome: Mail upkeep asks only about mail that is still in motion, and never more than a person can
clear in one sitting.

The first scheduled Mail run on December 25, 2026 stored 75 "what do you want done with this?"
questions at once. The history import had brought in years of starred mail, and every starred
conversation with no recorded place became a question. Only 2 of the 75 were about mail from the past
30 days.

## Done

- [x] At most 25 questions stay open at a time, the same limit Finance uses. New ones fill only the free
      places, newest mail first.
- [x] Mail with no new message in 30 days is never asked about because of a star or a rule. An open
      attention item or a goal still counts.
- [x] Each run closes the questions upkeep asked about mail that has gone quiet, with an audit event.
      Questions opened by a person's feedback stay.
- [x] Old starred mail no longer fills the 500 conversations one pass reads.

## Decisions

- Closing is the existing `dismissed` status, so nothing is deleted and no migration is needed. A new
  message brings the conversation back into scope.
- Questions close only while the Mail evidence is current, because a newer message may not have arrived.
- Nothing changes in the provider's mailbox. Stars stay.

## Remaining

- [ ] After deployment: the next Mail run leaves only questions about recent mail open.

## Evidence

- `apps/api/src/mail-assessment.test.ts`: the limit, the order, old mail and what closes.
- `apps/api/src/mail-stewardship-service.integration.test.ts`: closing in the database, and a second
  pass that asks nothing new.
