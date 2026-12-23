# Make Calendar and Mail right, then quick

Outcome: Calendar shows each real event once and knows when the person is free. Mail's "needs a reply"
means a person is waiting. Both take fewer taps. Third step of the December 23 plan to restore the
iPhone app's polish. Cooper approved the rest of the plan on December 23.

## Done: Calendar

- [x] One event for Notion Calendar, Luma and Partiful copies, and for one flight from two apps.
- [x] Repeating iCloud events read in full, for free time and for Next.
- [x] Next starts with what is happening now. Join and Directions are always there when they apply.
- [x] Title-first event form with a one-tap date suggestion, reminders and one shared More options.
- [x] Calendars save on tap. Any date from the Day title. A line at the current time.

## Done: Mail

- [x] "Needs a reply" only for recent mail from people, checked in SQL and in the shared rule.
- [x] Security notices stay, sign-in codes expire after an hour, build notices are filed.
- [x] Attachments open. Newest message first. Tappable counts. A two-line new-sender card.
- [x] Reply, Forward, Archive and Snooze on email opened from a link.
- [x] Agent features and unsaved snippets hidden until they work.

## Evidence

- `apps/api/src/calendar-duplicates.test.ts`, `calendar-icloud-series.test.ts`, and the availability and
  today suites.
- `apps/api/src/mail-upkeep.integration.test.ts`: reply, filing and code rules against PostgreSQL.
- `packages/domain/src/mail-rules.test.ts`: the same rules without a database.
- `apps/mobile/src/features/calendar` and `features/mail` suites.

## Decisions

- Build notices are filed rather than folded in the inbox. Filed and Move to inbox already undo it, so
  no extra question is asked.
- Every send keeps its review step. Sending your own words at once with ten seconds to undo needs a hold
  on the server, so it is separate work.

## Remaining

- [ ] Calendar: ask "Same dinner?" when unsure. Needs a table for the answer.
- [ ] Calendar: fold routine blocks, mark unapproved events, follow the phone's time zone when away, swipe
      between days, tap an empty hour, one clash line, an agent door.
- [ ] Mail: send your own reply at once with undo, one swipe stack for decisions, date pickers in filters.
- [ ] Mac check compiles the attachment viewer (`MailPresentationModule.swift`).
- [ ] Look at both on a simulator or iPhone.

## What could still fail

- The wider sender rules also file a person whose address looks like a machine's, such as
  "alerts@family.example". Move to inbox fixes that conversation only.
- Apple's viewer cannot show every file type. It then offers to share the file instead.
