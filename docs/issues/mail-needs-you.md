# Clear Mail one email at a time

Outcome: a person goes through the mail that needs them one email at a time, sees what it says before
opening all of it, and is done with each in one tap. Cooper approved the plan on December 24, 2026,
including that Got it archives in Gmail.

## Clear it

- [x] Mail the person sent stays under "Waiting on" and never returns to the inbox by itself.
- [x] "Not expecting a reply" takes a conversation off "Waiting on" until its next message, with Undo.
- [x] Got it archives, in the provider's mailbox too, and opens the next conversation, with Undo.
- [x] One mass email never counts as needing a reply.
- [x] An email with no text shows its file with no blank block.
- [x] Agents can do the same with `clear_mail_need`, and `search_mail` works on long messages.

## Read it

- [x] Attachments show a preview, an icon for the kind of file and a plain label.
- [x] An email with a date and time offers Add to calendar. The person checks the event before it saves.
- [x] A summary comes first, written during upkeep, with the full email one tap away.
- [x] Mail screens match row 3 of the full-app mockups.

## Evidence

- `integration/workspace-agent/mail-rules.integration.test.ts`: sent mail, mass mail and clearing, through MCP.
- `apps/mobile/src/features/mail/mail.test.tsx`, `inbox-picture.test.tsx`: Got it, the next conversation, Undo.
- `apps/mobile/src/features/mail/message-content.test.ts`: which emails are blank.
- `apps/api/src/workspace-search/service.integration.test.ts`: a message longer than a search vector allows.

- `integration/workspace-agent/mail-brief.integration.test.ts`: events, invitations, summaries, through MCP.
- `packages/domain/src/mail-event.test.ts`: which dates count as an event and which do not.
- `apps/mobile/src/features/mail/reader-brief.test.tsx`: summary first, the main button, adding an event.
- `apps/mobile/src/features/mail/attachments.test.tsx`: previews and labels.
- `apps/mobile/src/features/mail/held-send.test.ts`: Undo, the ten seconds and leaving the app.
- `apps/mobile/src/features/mail/drafts.test.tsx`: Send, closing with a draft kept, a waiting draft.
- Not proven here: the iPhone's own file previews, which only a native build can show.

## Decisions

- Clearing is nohmi's own record (`mail_thread_clears`, migration 0272). It holds up to the newest
  message at that time, so a later message counts again without any cleanup.
- A summary describes one message (`mail_thread_summaries`, migration 0273) and is hidden, not deleted,
  once a newer one arrives. An agent saying there is no event outranks a date found in the text.
- A question outranks a date found in its text, so "Are you free Friday at 3?" leads with Reply.
- A message the person wrote sends from one button with ten seconds to undo. A draft someone else
  prepared still opens on its review.
- The mockup's file and clock buttons in the composer are left out: nohmi cannot send files or send
  later yet. "Account notices" keeps its name, because it also holds payment notices.
- Got it uses the existing archive, so a new message brings the conversation back as Gmail does.
- An archived iCloud conversation can't be moved back yet, so Got it offers no Undo there.

- An event's time is read in the zone of the state in its address, unless the email names a zone or
  the state has more than one. A class in New York keeps its hour for someone reading in Chicago.

## Remaining

- [x] Merge #746 and #749.
- [x] Read an event's end when written "5:00 p.m. - 7:30 p.m.", and the address under the time.
- [x] Deploy the API with #749, then install a new build on Cooper's iPhone (December 24).
- [x] Leave "Having trouble viewing this email?" out of the opening, and stop it counting as a question.
- [x] See the new screens in an iPhone simulator with sample data (December 24).
- [x] Give an event's day and hours a line each, so a time never breaks in two.
- [ ] See photo and PDF previews, and Got it archiving, with a real mailbox on an iPhone.
