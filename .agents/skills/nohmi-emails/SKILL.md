---
name: nohmi-emails
description: Write, implement, preview and review transactional email sent by nohmi. Use for account verification, password recovery, address changes, waitlist confirmation, invitations, new product emails, shared HTML and text templates, inbox copy, brand consistency and email accessibility. Exclude user-authored messages in Mail and incoming mail.
---

# nohmi emails

Start with the [brand kit](../../../docs/design/brand-kit.md) and
[naming rules](../../../docs/product/naming.md). For durable work, reuse the
[existing checklist](../../../docs/engineering/work-context.md#mandatory-tracking-lifecycle)
for the effort. Check the [external boundary rules](../../../docs/engineering/external-boundary-reliability.md)
before changing delivery, links or provider settings.

## Establish the promise

Trace the send to its trigger, recipient, destination screen and server-side expiry.
Check what happens on a second request and on an expired link. Only promise what the
recipient can do. Use these starting points and recheck them when behavior changes.

| Message | Recipient and action |
| --- | --- |
| [Verification](../../../apps/api/src/auth/account-emails.ts) | Confirm the address for recovery. The link lasts 24 hours. |
| [Password reset](../../../apps/api/src/auth/service.ts) | Choose a new password within 1 hour. The request alone leaves the password unchanged. |
| [Email changed](../../../apps/api/src/auth/account-emails.ts) | Warn the previous verified address. Keep the new address private. Put the unexpected-change guidance before Contact support. |
| [Waitlist](../../../apps/api/src/auth/waitlist.ts) | Open the page within 30 minutes. The person still has to confirm there. |
| [Invitation](../../../apps/api/src/routes/auth.ts) | Use the invited address and have a phone ready. Show the actual invitation deadline with its time zone. |

## Write for the inbox

- Use lowercase nohmi. Name the event or task in a short subject. Give the inbox
  preview one more useful fact, such as when the link expires.
- Keep addresses, codes, tokens and other private details out of subjects and previews.
  Assume the first visible line might also appear on a lock screen.
- Use a sentence-case heading, a short explanation and one specific action such as
  “Reset password”. Put the deadline beside it. Explain what to do if the request
  was unexpected. Distinguish an unrequested link someone can ignore from a completed
  account change that calls for help. Skip greetings, promotions and decorative sign-offs.

## Render once

Extend the [shared renderer](../../../apps/api/src/auth/transactional-email.ts).
Pass a typed event and envelope recipient through the existing
[delivery service](../../../apps/api/src/email-delivery.ts). Keep the queue, retry
and failure behavior intact. Render text and HTML from the same words and destination.
Put the complete action URL on its own line in text.

- Build links from the configured app origin. Encode values and escape HTML. Preserve
  the app's query parameters for verification and reset and URL fragments for waitlist
  and signup. Keep credentials out of images, logs, analytics and redirects.
- Reuse the warm paper background, graphite button, system type and shipped mark with
  empty alt text beside live “nohmi” text. Keep every instruction readable with images
  blocked. Avoid tracking pixels, web fonts, scripts and forms.
- Use one column, a language declaration, one real heading, paragraphs, presentation
  tables and a descriptive, keyboard-focusable link. Inline essential styles. Treat
  media queries as enhancements. Aim for 17px body text, at least 4.5:1 text contrast,
  a 44px or larger tap target and visible focus in both themes.

## Check the result

Add a synthetic example to the [offline preview](../../../scripts/preview-emails.mts)
and [renderer tests](../../../apps/api/src/auth/transactional-email.test.ts). Exercise
the sending route with captured mail. Verify the recipient, destination, encoded token,
timing, privacy and equivalent content in both formats. Run from the repository root.

```sh
pnpm exec tsx scripts/preview-emails.mts > /tmp/nohmi-emails.html
pnpm exec vitest run apps/api/src/auth/transactional-email.test.ts apps/api/src/auth/account-email.integration.test.ts apps/api/src/email-delivery.test.ts --maxWorkers 1
node scripts/check-public-brand-contract.mjs
```

Read the preview at desktop and 320px widths, with dark mode, images off and plain
text. Check enlarged text, keyboard access, reading order and stripped styles in the
actual rendered HTML. The offline viewer disables navigation. Use the captured URL
in a test environment to check the next screen.

Report browser checks separately from real inbox delivery. Only send to an explicitly
authorized test mailbox. For a live check, verify receipt, sender authentication and
the destination without exposing the token or consuming a real recovery link.
