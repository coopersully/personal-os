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

- [ ] Attachments show a preview, an icon for the kind of file and a plain label.
- [ ] An email with a date and time offers Add to calendar. The person checks the event before it saves.
- [ ] A summary comes first, written during upkeep, with the full email one tap away.
- [ ] Mail screens match row 3 of the full-app mockups.

## Evidence

- `integration/workspace-agent/mail-rules.integration.test.ts`: sent mail, mass mail and clearing, through MCP.
- `apps/mobile/src/features/mail/mail.test.tsx`, `inbox-picture.test.tsx`: Got it, the next conversation, Undo.
- `apps/mobile/src/features/mail/message-content.test.ts`: which emails are blank.
- `apps/api/src/workspace-search/service.integration.test.ts`: a message longer than a search vector allows.

## Decisions

- Clearing is nohmi's own record (`mail_thread_clears`, migration 0272). It holds up to the newest
  message at that time, so a later message counts again without any cleanup.
- Got it uses the existing archive, so a new message brings the conversation back as Gmail does.
- An archived iCloud conversation can't be moved back yet, so Got it offers no Undo there.

## Remaining

- [ ] Merge, deploy the API, then install a new build on Cooper's iPhone.
