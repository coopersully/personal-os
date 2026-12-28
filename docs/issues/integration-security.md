# Connection security

## Account email

The email release owner is responsible for verification through production. Cooper
authorized shipping the five approved templates and checking the sender picture.
Keep the recipient, sign-in and token rules intact across HTML and plain text.

- [x] Route verification, reset, changed address, waitlist and invitation sends through
      the [shared renderer](../../apps/api/src/auth/transactional-email.ts).
- [x] Document the [email skill](../../.agents/skills/nohmi-emails/SKILL.md) and
      [offline preview](../../scripts/preview-emails.mts). Verify wording, destinations,
      expiration, privacy and accessibility. Omit recipient data in skipped-send logs.
- [ ] Check the release revision and public health after deployment. Verify receipt and
      authentication with the authorized demo inbox. If receipt or action links regress,
      revert the renderer change through the protected release process.
- [ ] Verify sender artwork separately in supported inboxes. Confirm mailbox control
      and provider eligibility before linking a public sender profile.

The template review covered light mode, narrow dark mode, blocked images with embedded
styles stripped and enlarged text in Chromium and WebKit. All five links showed focus
outlines. Chromium axe scans reported no violations in either theme. Browser checks
cannot establish native inbox rendering or delivery. The prior live recovery check
predates these templates.
